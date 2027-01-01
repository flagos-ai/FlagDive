import {SpeechGate} from '../../solo/turns.cjs';

// Order numbers belong to the original plan, even as completed steps
// accumulate. Never count from the queue head or skip a broken pair.
function bindOrders(task,snapshot){
  const orders=[],items=new Set(),numbers=new Set();
  for(let i=0;i<snapshot.steps.length;i+=2){
    const pick=task.stepAt(i),place=task.stepAt(i+1);
    if(pick.kind!=='pick'||place?.kind!=='deposit'||
       !Number.isSafeInteger(pick.order)||pick.order<1||numbers.has(pick.order)||
       !Number.isSafeInteger(pick.item)||pick.item<0||items.has(pick.item)||
       pick.order!==place.order||pick.item!==place.item)throw Error('Invalid order queue');
    numbers.add(pick.order);
    items.add(pick.item);
    orders.push(Object.freeze({order:pick.order,index:i+1,item:pick.item,
      pickId:snapshot.steps[i].step_id,stepId:snapshot.steps[i+1].step_id}));
  }
  return Object.freeze(orders);
}

// Energy can stop dispatch, never select a destination. Bind the affected
// deposit before listening so a late correction cannot roll onto the next item.
export function armInterrupt(task,index,item,{scoped=false,queued=false}={}){
  const snapshot=task.snapshot();
  const affected=snapshot.steps[index];
  if(!Number.isSafeInteger(index)||!Number.isSafeInteger(item)||item<0||snapshot.status!=='active'||
      affected?.kind!=='deposit'||index>snapshot.confirmed||index<snapshot.confirmed-1)
    throw Error('No active deposit');
  // Bind only the immediately following untouched pick/deposit pair. Never
  // search ahead for another order if this one is missing or has changed.
  let next,ticket,orders;
  if(scoped||queued){
    if(task.stepAt(index)?.item!==item)throw Error('Wrong active parcel');
    if(queued){
      orders=bindOrders(task,snapshot);
      next=orders.find(o=>o.index===index+2);
    }else{
      const pick=task.stepAt(index+1),place=task.stepAt(index+2);
      if(pick?.kind==='pick'&&place?.kind==='deposit'&&pick.item===place.item&&
          Number.isSafeInteger(pick.item)&&pick.item>=0&&pick.item!==item){
        next=Object.freeze({index:index+2,item:pick.item,pickId:snapshot.steps[index+1].step_id,
          stepId:snapshot.steps[index+2].step_id});
      }
    }
  }
  const gate=new SpeechGate({pause:(_,onset)=>{
    if(task.generation!==snapshot.generation)throw Error('Superseded listener');
    task.pause();
    ticket=Object.freeze({onset,generation:task.generation,index,item,stepId:affected.step_id,
      ...(scoped||queued?{scoped:true,next,orders}:{})});
  }});
  gate.armed=true;
  return (packet,startedAt)=>{
    if(ticket||!Buffer.isBuffer(packet)||packet.length!==640)throw Error('Invalid voice packet');
    gate.input(packet,startedAt);
    return ticket;
  };
}

// A completed or in-flight release can only be reconciled, never replayed.
// Readback is host-owned. It must return unknown while settlement is pending.
export async function applyInstruction(task,ticket,intent,readback){
  const current=task.snapshot();
  const {index,generation,stepId}=ticket;
  const prior=current.steps[index];
  if(current.status!=='paused'||current.generation!==generation||
      prior?.kind!=='deposit'||prior.step_id!==stepId)
    throw Error('Superseded voice instruction');
  if(intent==='pause'||intent==='unclear')return 'paused';
  const resume={generation,authorized:true,readback};
  if(intent==='resume'){
    await task.resume(resume);
    return 'resumed';
  }
  if(ticket.scoped){
    const match=typeof intent==='string'&&/^(current|next|order[1-9]\d*):([ABC])$/.exec(intent);
    if(!match)throw Error('Invalid voice instruction');
    intent=match[2];
    const numbered=match[1].startsWith('order');
    const order=numbered&&ticket.orders?.find(o=>'order'+o.order===match[1]);
    if(numbered&&(!order||order.index<index))throw Error('Unknown or completed order');
    if(match[1]==='next'||order?.index>index){
      const target=order||ticket.next;
      if(!target)throw Error('No pending next parcel');
      const pick=current.steps[target.index-1],place=current.steps[target.index];
      if(pick?.step_id!==target.pickId||pick.state!=='pending'||
         place?.step_id!==target.stepId||place.state!=='pending')
        throw Error('No pending next parcel');
      // Reconcile the interrupted deposit before changing the future one.
      // An unknown release leaves both destinations untouched and paused.
      await task.control({...resume,kind:'revise',from:target.index,remove:1,
        steps:[{...task.stepAt(target.index),bin:intent}]});
      return numbered?'order_redirected':'next_redirected';
    }
  }
  if(!['A','B','C'].includes(intent))throw Error('Invalid voice instruction');
  if(prior.state==='confirmed'){
    await task.resume(resume);
    return 'too_late';
  }

  try{
    await task.control({...resume,kind:'revise',from:index,remove:1,
      steps:[{...task.stepAt(index),bin:intent}]});
  }catch(e){
    // TaskState may confirm the unknown step while reconciling the revision.
    const pending=task.snapshot();
    if(pending.generation!==generation||e.message!=='Reconciled step cannot be replaced'||
        pending.steps[index]?.state!=='confirmed')throw e;
    if(pending.status==='paused')await task.resume(resume);
    return 'too_late';
  }
  return 'redirected';
}
