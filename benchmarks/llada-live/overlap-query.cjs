'use strict';
// Overlap two read-only requests to the same Venus endpoint. This module has
// no dispatch capability. A speculative reply is single-use and only applies
// to the exact request (including the screen) after classification.
const {query}=require('./venus-channel.cjs');
function overlap(prompt,signal,emit,ask=query){
  signal.throwIfAborted();
  const key=JSON.stringify(prompt);
  const prediction=ask(prompt,signal).then(reply=>({reply}),error=>({error}));
  let spent=false;
  return async(request,current)=>{
    current.throwIfAborted();
    signal.throwIfAborted();
    if(spent)return ask(request,current);
    spent=true;
    if(JSON.stringify(request)!==key){
      const view=x=>x.messages?.at(-1)?.content?.[1]?.image_url?.url;
      emit('proposal.changed',{pixels:view(request)!==view(prompt)});
      return ask(request,current);
    }
    const {reply,error}=await prediction;
    current.throwIfAborted();
    signal.throwIfAborted();
    emit('proposal.join',{});
    if(error)throw error;
    return reply;
  };
}
module.exports={overlap};
