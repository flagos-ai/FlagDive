'use strict';
// Test-only transport observer. None of these counters feed the actor.
const {createHash}=require('node:crypto');

function observe(sink){
  let current;
  const start=(session,unit=0)=>({session,unit,wire:0,applied:0,invalid:0,
    accepted:0,retired:0,rejected:0,proposals:0,idle:0});
  function incoming(event){
    if(event.type==='session.created'){
      current=start(createHash('sha256').update(event.session.id).digest('hex').slice(0,16));
      return;
    }
    if(!current)return;
    if(event.type==='response.function_call_arguments.done')current.wire++;
    if(event.type==='conversation.item.done'&&event.item?.type==='function_call_output')current.applied++;
    if(event.type==='sglang.unit.done'&&event.sglang?.media_time?.duration_ms>0){
      if(event.unit_id!=='unit_'+current.unit)throw Error('Unexpected audit clock');
      sink.push(current);
      const prior=current;
      current=start(prior.session,prior.unit+1);
    }
  }
  function note(type,data){
    if(!current)return;
    if(type==='tool_call')current.accepted++;
    if(type==='argument.rejected')current.invalid++;
    if(type==='tool.retired')current.retired++;
    if(type==='input.rejected')current.rejected++;
    if(type==='decision.followup'&&data.reason==='finish.review'&&data.same)current.reserved=true;
    // Pi is invoked after the corresponding unit has closed.
    if(sink.length&&type==='pi.dispatch')sink.at(-1).proposals++;
    if(sink.length&&type==='no_call')sink.at(-1).idle++;
    if(sink.length&&type==='decision.challenge')sink.at(-1).challenged=true;
  }
  return {incoming,note};
}
module.exports={observe};
