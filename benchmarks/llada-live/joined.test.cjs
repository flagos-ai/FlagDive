'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {session}=require('./joined.cjs');
const {plan,model}=require('./venus-channel.cjs');
const tools=[{name:'type'},{name:'finish'}];

function start(){
  const link=session();
  link.receive({kind:'start',config:{type:'ready',chunk_ms:400,sample_rate:16000,preview_only:true}});
  return link;
}
const handoff=seq=>({kind:'chunk',packet:{seq,state:'response',delegations:['goal']},goals:['goal']});
const answer=(name,id)=>({model,choices:[{finish_reason:'tool_calls',message:{tool_calls:[
  {type:'function',id,function:{name,arguments:'{}'}}]}}]});
function job(ask){
  const calls=[];
  const link=start();
  const request=link.receive(handoff(0));
  return {calls,link,run:()=>plan({ask,tools,emit(){},goal:'goal',frame:async()=>({png:'AA=='}),
    current:()=>link.current(request),signal:new AbortController().signal,
    dispatch:async call=>{calls.push(call.name);return {status:'saved'}}})};
}
test('closed goals need agreement and the latest speech identity',()=>{
  const l=start();
  assert.equal(l.receive({kind:'text',text:'call type'}),undefined);
  const r=l.receive(handoff(0));
  l.receive({kind:'clear',epoch:1});
  assert.equal(l.current(r),true);
  assert.throws(()=>l.receive({...handoff(1),goals:['other']}));
  assert.equal(l.current(r),false);
});
test('no text execution, incomplete call, duplicate ID or stale write',async()=>{
  const valid=answer('type','one');
  for(const invalid of [{model,choices:[{message:{content:'type()'}}]},
      {...valid,model:'other'},{model,choices:[{...valid.choices[0],finish_reason:'length'}]},
      answer('unknown','one')]){
    const j=job(async()=>invalid);
    await assert.rejects(j.run());
    assert.deepEqual(j.calls,[]);
  }
  const dup=job(async()=>valid);
  await assert.rejects(dup.run(),/duplicate/);
  assert.deepEqual(dup.calls,['type']);
  const late=job(async()=>{late.link.cancel();return valid});
  await assert.rejects(late.run(),/Superseded/);
  assert.deepEqual(late.calls,[]);
});
test('only the next visual request sees the receipt of the accepted action',async()=>{
  let turn=0;
  const j=job(async body=>{
    if(!turn++){
      assert.equal(body.messages.length,2);
      return answer('type','one');
    }
    assert.equal(body.messages.at(-2).tool_call_id,'one');
    assert.equal(body.messages.at(-1).role,'user');
    return answer('finish','two');
  });
  await j.run();
  assert.deepEqual(j.calls,['type','finish']);
});

const {grade}=require('./joined-score.cjs');
const sha=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
test('strict C-X completion requires the entire delegation to disk chain',()=>{
  const pcm=Buffer.alloc(12800);
  const events=[];
  const add=(event,data)=>events.push({event,ms:events.length*100,...data});
  add('start',{task_id:'t',revision:0,samples:6400,sha:sha(pcm)});
  add('handoff',{seq:1});
  for(const [id,name,status] of [['a','type','saved'],['b','finish','observed']]){
    add('vision',{frame:events.length});
    add('tool_call',{id,name,args:{text:'example'}});
    add('pi.before',{id,permitted:true});
    add('submitted',{id,task_id:'t',revision:0});
    add('device',{id,name,status,hash:sha('example')});
    add('pi.outcome',{id,isError:false});
    add('receipt',{id,result:{status}});
  }
  add('cutoff',{reason:'finish'});
  add('drained',{sent:5,accepted:5,seen:5});
  add('done',{errors:0,code:0});
  const row={arm:'C',index:1,status:0,document:'example',events};
  const check=x=>grade(x,'example',pcm).strict;
  assert.equal(check(row),true);
  for(const e of events)assert.equal(check({...row,events:events.filter(x=>x!==e)}),false,e.event);
  for(const [key,field,value] of [['submitted','revision',1],['tool_call','args',{text:'other'}],
      ['drained','accepted',4],['cutoff','ms',5],['vision','frame',99],['device','hash',sha('wrong')]]){
    const bad=structuredClone(row);
    bad.events.find(e=>e.event===key)[field]=value;
    assert.equal(check(bad),false,key);
  }
  assert.equal(check({...row,document:'wrong'}),false);
});

test('retry only a failed inference, never a desktop mutation or superseded request',async()=>{
  for(const kind of ['recover','disabled','superseded','device','persistent']){
    let calls=0,actions=0,current=true,views=0;
    const error=()=>Object.assign(Error('HTTP 500'),{status:500});
    const result=plan({goal:'goal',tools,current:()=>current,
      signal:new AbortController().signal,emit(){},frame:async()=>({frame:++views,png:'AA=='}),
      recover:kind!=='disabled',ask:async()=>{
        calls++;
        if(kind==='superseded')current=false;
        if(kind==='persistent'||calls===1&&kind!=='device')throw error();
        return answer('finish','ok');
      },
      dispatch:async()=>{actions++;if(kind==='device')throw error();return {status:'observed'}}});
    if(kind==='recover')await result;
    else await assert.rejects(result);
    assert.equal(calls,['recover','persistent'].includes(kind)?2:1);
    assert.equal(views,calls);
    assert.equal(actions,['recover','device'].includes(kind)?1:0);
  }
});
test('D sends only a current validated handoff through negotiated text input',()=>{
  const {inject}=require('./desk-run.cjs');
  const link=start(),request=link.receive(handoff(0));
  const controller=new AbortController();
  const transfer={signal:controller.signal,request,current:()=>link.current(request)};
  const posts=[],rt={post:e=>posts.push(e)};
  assert.throws(()=>inject(rt,transfer));
  rt.canRemind=true;
  assert.equal(inject(rt,transfer).seq,0);
  assert.deepEqual(posts[0].item.content,[{type:'input_text',text:'goal'}]);
  link.cancel();
  assert.throws(()=>inject(rt,transfer));
  controller.abort();
  assert.throws(()=>inject(rt,transfer));
  assert.equal(posts.length,1);
});

test('reject a batch in full, reobserve once, and never dispatch rejected IDs',async()=>{
  for(const kind of ['repair','stale','same-view','duplicate','repeat','disabled']){
    let asked=0,views=0,live=true;
    const writes=[];
    const run=plan({goal:'goal',tools,current:()=>live,serial:kind!=='disabled',
      signal:new AbortController().signal,emit(){},
      frame:async()=>({frame:kind==='same-view'?1:++views,png:'AA=='}),
      ask:async p=>{
        asked++;
        if(asked===2){
          assert.match(p.messages[0].content,/均未执行/);
          if(kind!=='repeat')return answer('finish',kind==='duplicate'?'a':'fresh');
        }
        if(kind==='stale')live=false;
        const a=answer('type','a');
        a.choices[0].message.tool_calls.push(answer('type','b').choices[0].message.tool_calls[0]);
        return a;
      },
      dispatch:async c=>{writes.push(c.id);return {status:'observed'}}});
    if(kind==='repair')await run;
    else await assert.rejects(run);
    assert.deepEqual(writes,kind==='repair'?['fresh']:[]);
    assert.equal(asked,['repair','duplicate','repeat'].includes(kind)?2:1);
  }
});

test('a read-only 500 recovery needs a newer frame and shares the delegation repair limit',async()=>{
  for(const mode of ['stale','repeated','after-scope','interrupt']){
    const live=new AbortController(),sent=[],observed=[];
    let queries=0,screen=0;
    const run=plan({goal:'edit',tools,signal:live.signal,emit(){},current:()=>true,
      serial:true,recover:true,acceptFirst:call=>call.id!=='bad',
      frame:async after=>{
        observed.push(after);
        if(after!==undefined&&mode==='interrupt')live.abort();
        return {frame:mode==='stale'?1:++screen,png:'AA=='};
      },
      ask:async()=>{
        queries++;
        if(queries===1&&mode==='after-scope')return answer('type','bad');
        if(queries===2)return answer('type','granted');
        if(queries>3)return answer('finish','late');
        throw Object.assign(Error('server error'),{status:500});
      },
      dispatch:async call=>{sent.push(call.id);return {status:'saved'}}
    });
    await assert.rejects(run,mode==='stale'?/fresh view/:mode==='interrupt'?{name:'AbortError'}:/server error/);
    const changed=mode==='after-scope'||mode==='repeated';
    assert.equal(queries,changed?3:1);
    assert.deepEqual(observed,changed?[undefined,1,undefined]:[undefined,1]);
    assert.deepEqual(sent,changed?['granted']:[]);
  }
});
