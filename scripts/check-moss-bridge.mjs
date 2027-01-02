// No connection, service credentials, real media or inference. Import the
// official optional SDK from a separate, caller-provided installation.
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createLiveTask} from '../FlagDive/pi/live-task.mjs';
import {mossRunner} from '../FlagDive/pi/live-adapters.mjs';

const {createDelegationBridge}=await import(pathToFileURL(process.argv[2]));
const step={device:'mock',kind:'edit',ttl_ms:3000};
const frames=[],started=Promise.withResolvers();
let writes=0,aborted=false;
const run=mossRunner(({delegationId})=>createLiveTask({
  plan:[step,step],scope:{},authorize:()=>true,
  async decide({kind,signal}){
    if(delegationId==='interrupt'){
      started.resolve();
      await new Promise(r=>signal.addEventListener('abort',()=>{aborted=true;r()},{once:true}));
    }
    return {kind,args:{}};
  },
  devices:{mock:{type:'computer',actions:['edit'],
    dispatch(_,ctx){ctx.guard();writes++;ctx.accepted()},
    verify(_,ctx){ctx.observed();return true}
  }}
}));
const bridge=createDelegationBridge({run,send(frame){
  frames.push(frame);
  assert.equal(bridge.handle({action:frame.action+'ed',
    data:{client_event_id:frame.event_id,delegation_id:frame.delegation_id}}),true);
}});
function submit(id){
  bridge.handle({action:'session.delegation.created',data:{delegation:{id,target:'client',type:'delegation'},
    objective:'Mock edit',purpose:'task',context:[]}});
}
try{
  bridge.handle({action:'session_attached',data:{session_id:'offline',delegation:'client'}});
  submit('first');submit('first');
  await bridge.whenIdle();await bridge.flush();
  assert.deepEqual(frames.map(x=>[x.action,x.status,x.content]),[
    ['session.thinking.append','in_progress','Verified 1/2'],
    ['session.commentary.append','completed','Verified 2/2']
  ]);
  submit('interrupt');await started.promise;
  bridge.handle({action:'session.delegation.cancelled',data:{delegation_id:'interrupt'}});
  await bridge.whenIdle();await bridge.flush();
  assert.equal(aborted,true);
  assert.equal(writes,2);
  assert.equal(frames.length,2);
  assert.equal(bridge.stats.pending,0);
  console.log({writes,aborted,frames:frames.length,...bridge.stats});
}finally{await bridge.close()}
