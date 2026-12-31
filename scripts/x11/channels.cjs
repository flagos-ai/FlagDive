'use strict';
// Read-only diagnostics. No session text, argument, audio, image, path, or
// identifier is included in the summary. Legacy deltas without response IDs
// cannot establish attribution to an individual response.
const {Transcript}=require('../../FlagDive/solo/transcript.cjs');
const {tools}=require('../../FlagDive/plugins/computer/x11.cjs');
function channels(events){
  const filter=new Transcript(['computer',...tools().map(t=>t.name)]);
  const formats=new Set(),tagged=new Set(),native=new Set(),completed=new Map();
  let calls=0,invalid=0,ack=0,posted=0,unbound=false;
  for(const e of events){
    const id=e.response_id;
    if(e.type==='wire'){
      if(e.kind==='response.done'){
        filter.end(id);
        if(id)completed.set(id,e.output_types);
      }
      if(e.kind==='response.function_call_arguments.done'){
        calls++;
        if(id)native.add(id);
      }
      if(e.error_code==='invalid_function_call')invalid++;
    }
    if(e.type==='tool.applied')ack++;
    if(e.type==='input.sent')posted++;
    let format;
    if(e.type==='transcript.markup')format=e.format==='json'?'json':'xml';
    if(e.type==='text')format=filter.push(id,e.text??'').format;
    if(!format)continue;
    formats.add(format);
    if(id)tagged.add(id);
    else unbound=true;
  }
  const messageOnly=[...tagged].filter(id=>{
    const out=completed.get(id);
    return out?.length>0&&out.every(t=>t==='message')&&!native.has(id);
  }).length;
  return {calls,invalid,ack,posted,formats:[...formats].sort(),unbound,
    taggedResponses:tagged.size,messageOnly};
}
module.exports={channels};
if(require.main===module){
  const fs=require('node:fs');
  for(const file of process.argv.slice(2)){
    const events=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
    console.log(JSON.stringify(channels(events)));
  }
}
