'use strict';
// A matching image alone cannot establish document identity. Revoke the
// whole diagnostic on a new document, another tab or loss of the target.
function watchPage(page,cancel){
  cancel.signal.throwIfAborted();
  const stop=()=>cancel.abort(Error('review surface changed'));
  const context=page.context();
  const events=[[page,'framenavigated'],[page,'close'],[page,'crash'],[context,'page']];
  for(const [owner,event] of events)owner.on(event,stop);
  cancel.signal.addEventListener('abort',()=>{
    for(const [owner,event] of events)owner.off(event,stop);
  },{once:true});
  if(page.isClosed()||context.pages().length!==1||context.pages()[0]!==page)stop();
  cancel.signal.throwIfAborted();
}

module.exports={watchPage};
