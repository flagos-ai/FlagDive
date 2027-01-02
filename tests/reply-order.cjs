// Offline pressure check for the live result ledger. Retain only the arrival
// order and local timestamps. No original tools, arguments, output or media.
'use strict';
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const {tools}=require('../FlagDive/plugins/computer/live-input.cjs');

function replay(path){
  const ids=new Map(),resolved=new Map(),wait=[];
  let now=0,prior=-1,descents=0,depth=0;
  const session=new Realtime({scope:'live-input',taskPrompt:'Offline check',hz:10,
    transport(){throw Error('No transport')},tools:tools(),omni:true,quiet:true,
    onCall(){},onClose(){},emit(){}});
  session.receipts=true;
  session.state='ready';
  session.ws={readyState:1,bufferedAmount:0,terminate(){},send(raw){
    const {item}=JSON.parse(raw);
    assert.equal(item.type,'function_call_output');
    assert.equal(item.call_id,String(wait.length));
    const elapsed=now-resolved.get(item.call_id);
    assert.ok(elapsed>=0);
    wait.push(elapsed);
  }};
  for(const line of readFileSync(path,'utf8').split('\n')){
    if(!line)continue;
    const {type,id,ms}=JSON.parse(line);
    if(!['tool_call','tool_result'].includes(type))continue;
    assert.ok(Number.isSafeInteger(ms)&&ms>=now&&typeof id==='string');
    now=ms;
    if(type==='tool_call'){
      assert.ok(!ids.has(id));
      ids.set(id,String(ids.size));
      session.event({type:'response.function_call_arguments.done',call_id:ids.get(id),
        name:'key',arguments:'{}'});
      depth=Math.max(depth,ids.size-wait.length);
    }else{
      const key=ids.get(id);
      assert.ok(key!==undefined&&!resolved.has(key));
      resolved.set(key,now);
      if(+key<prior)descents++;
      prior=+key;
      assert.equal(session.respond(key,{posted:false,status:'rejected'}),true);
    }
  }
  assert.ok(wait.length>0&&wait.length===ids.size);
  session.close();
  return {descents,depth,wait};
}

const runs=process.argv.slice(2).map(replay);
assert.ok(runs.length>0,'pass private events.jsonl paths');
const delays=runs.flatMap(r=>r.wait).sort((a,b)=>a-b);
const percentile=p=>delays[Math.ceil(delays.length*p)-1];
console.log(JSON.stringify({runs:runs.length,results:delays.length,
  original_descents:runs.reduce((sum,r)=>sum+r.descents,0),
  peak:Math.max(...runs.map(r=>r.depth)),delayed:delays.filter(ms=>ms>0).length,
  p50_ms:percentile(.5),p95_ms:percentile(.95),max_ms:delays.at(-1)}));
