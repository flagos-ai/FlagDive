'use strict';
// Operator only, after input has been revoked. No grade goes to the model.
const fs=require('node:fs');
const path=require('node:path');

function verify(events,grade){
  const calls=new Map(),posted=new Map();
  let edited=false,clicked=false,saved=false,requested=false,complete=false;
  for(const e of events){
    if(e.type==='tool_call')calls.set(e.id,e);
    if(e.type==='input.sent')posted.set(e.id,e.name);
    if(e.type==='input.observed'&&posted.get(e.id)===e.name){
      posted.delete(e.id);
      const action=calls.get(e.id);
      if(action?.name!==e.name)continue;
      if(e.name==='click')clicked=true;
      if(e.name==='type'){edited=true;saved=false}
      if(e.name==='key'&&action.args.key==='ctrl+s'&&edited)saved=true;
    }
    if(e.type==='verification.requested')requested=true;
    if(e.type==='computer.done')complete=e.stats.errors===0&&e.stats.frames===e.stats.accepted;
  }
  const effect=Array.isArray(grade.selected)?
    clicked&&grade.selected.length===1&&grade.selected[0]===grade.target:
    saved&&grade.saved===true;
  const exact=grade.exact===true;
  const verified=complete&&!posted.size&&exact&&effect;
  return {requested,exact,verified,done:requested&&verified};
}
module.exports={verify};
if(require.main===module){
  const dir=process.argv[2];
  const read=name=>fs.readFileSync(path.join(dir,name),'utf8');
  const result=verify(read('events.jsonl').trim().split('\n').map(JSON.parse),JSON.parse(read('grade.json')));
  fs.writeFileSync(path.join(dir,'verification.json'),JSON.stringify(result)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify(result));
}
