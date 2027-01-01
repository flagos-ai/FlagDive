import {SpeechGate} from '../../solo/turns.cjs';

// Energy can stop dispatch, never select a destination. Bind the affected
// deposit before listening so a late correction cannot roll onto the next item.
export function armInterrupt(task,index,item){
  const snapshot=task.snapshot();
  const affected=snapshot.steps[index];
  if(!Number.isSafeInteger(item)||item<0||snapshot.status!=='active'||affected?.kind!=='deposit'||index>snapshot.confirmed||index<snapshot.confirmed-1)
    throw Error('No active deposit');
  let ticket;
  const gate=new SpeechGate({pause:(_,onset)=>{
    if(task.generation!==snapshot.generation)throw Error('Superseded listener');
    task.pause();
    ticket=Object.freeze({onset,generation:task.generation,index,item,stepId:affected.step_id});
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
  if(!['A','B','C'].includes(intent))throw Error('Invalid voice instruction');
  if(prior.state==='confirmed'){
    await task.resume(resume);
    return 'too_late';
  }

  try{
    await task.control({...resume,kind:'revise',from:index,remove:1,
      steps:[{kind:'deposit',item:ticket.item,bin:intent}]});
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
