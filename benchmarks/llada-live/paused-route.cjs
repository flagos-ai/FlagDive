'use strict';
// Offline classifier comparison. This entry point never loads the desktop.
const {createInterface}=require('node:readline');
const {createHash}=require('node:crypto');
const {interpret}=require('./turn-policy.cjs');
const {query}=require('./venus-channel.cjs');
const digest=x=>createHash('sha256').update(x).digest('hex');

async function run(lines){
  const seen=new Set();
  for await(const line of lines){
    const goal=JSON.parse(line);
    if(typeof goal!=='string'||!goal.trim()||goal.length>2048||seen.has(goal))throw Error('Unexpected input');
    seen.add(goal);
    for(const distinguish of (seen.size%2?[false,true]:[true,false])){
      const start=performance.now();
      const k={hash:digest(goal),distinguish};
      try{
        const result=await interpret({goal,paused:true,overlap:true,proof:true,amend:true,axes:true,
          repair:true,distinguish,ask:query,signal:AbortSignal.timeout(8000)});
        console.log(JSON.stringify({...k,...result,ms:Math.round(performance.now()-start)}));
      }catch(e){
        console.log(JSON.stringify({...k,error:e.name}));
      }
    }
  }
}
if(require.main===module)run(createInterface({input:process.stdin})).catch(()=>{process.exitCode=1});
