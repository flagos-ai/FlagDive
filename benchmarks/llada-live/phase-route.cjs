'use strict';
// One route per distinct closed input. Preserve the adapter's actual punctuation handling.
const {createHash}=require('node:crypto');
const {createInterface}=require('node:readline');
const {interpret}=require('./turn-policy.cjs');
const digest=goal=>createHash('sha256').update(goal).digest('hex');
const label=s=>s.replace(/[。！! ]+$/u,'');
async function run(lines){
  const seen=new Set();
  for await(const input of lines){
    const goal=JSON.parse(input);
    if(typeof goal!=='string'||!goal.trim()||goal.length>2048||seen.has(goal))throw Error('Unexpected input');
    seen.add(goal);
    const start=performance.now(),hash=digest(goal);
    try{
      const r=await interpret({goal,paused:false,overlap:true,proof:true,axes:true,signal:AbortSignal.timeout(8000)});
      console.log(JSON.stringify({hash,...r,ms:Math.round(performance.now()-start)}));
    }catch(e){
      console.log(JSON.stringify({hash,error:e.message.slice(0,90),ms:Math.round(performance.now()-start)}));
    }
  }
}
if(require.main===module)run(createInterface({input:process.stdin})).catch(()=>{process.exitCode=1});
module.exports={digest,label};
