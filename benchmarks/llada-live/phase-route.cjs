'use strict';
// One route per distinct closed input. Preserve the adapter's actual punctuation handling.
const {createHash}=require('node:crypto');
const {createInterface}=require('node:readline');
const {interpret}=require('./turn-policy.cjs');
const {query}=require('./venus-channel.cjs');
const {changes}=require('./route-proof.cjs');
const digest=goal=>createHash('sha256').update(goal).digest('hex');
const label=s=>s.replace(/[。！! ]+$/u,'');
// Keep the actor and its permissions unchanged. Only the read-only probe
// can supply the alternate policy.
function requestChangeFirst(prompt,signal){
  return query({...prompt,messages:[{role:'system',content:changes},...prompt.messages.slice(1)]},signal);
}
async function run(lines,changeFirst=false){
  const seen=new Set();
  for await(const input of lines){
    const goal=JSON.parse(input);
    if(typeof goal!=='string'||!goal.trim()||goal.length>2048||seen.has(goal))throw Error('Unexpected input');
    seen.add(goal);
    const start=performance.now(),hash=digest(goal);
    try{
      const r=await interpret({goal,ask:changeFirst?requestChangeFirst:query,paused:false,overlap:true,proof:true,axes:true,signal:AbortSignal.timeout(8000)});
      console.log(JSON.stringify({hash,changeFirst,...r,ms:Math.round(performance.now()-start)}));
    }catch(e){
      console.log(JSON.stringify({hash,changeFirst,error:e.message.slice(0,90),ms:Math.round(performance.now()-start)}));
    }
  }
}
if(require.main===module)run(createInterface({input:process.stdin}),process.argv[2]==='--change-first').catch(()=>{process.exitCode=1});
module.exports={digest,label};
