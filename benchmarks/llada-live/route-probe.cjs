'use strict';
// One closed Live goal per line. No audio transcripts, no desktop tools.
const {interpret}=require('./turn-policy.cjs');
const {createInterface}=require('node:readline');
async function run(lines){
  for await(const line of lines){
    const {goal,paused}=JSON.parse(line);
    if(typeof goal!=='string'||!goal.trim()||goal.length>2048)throw Error('Invalid goal');
    const digest=require('node:crypto').createHash('sha256').update(goal).digest('hex');
    for(const proof of (paused?[false]:[false,true])){
      const start=performance.now();
      try{
        const r=await interpret({goal,paused,overlap:!paused,scope:paused,proof,signal:AbortSignal.timeout(8000)});
        console.log(JSON.stringify({digest,proof,...r,ms:Math.round(performance.now()-start)}));
      }catch(e){
        console.log(JSON.stringify({digest,proof,error:e.message.slice(0,90),ms:Math.round(performance.now()-start)}));
      }
    }
  }
}
if(require.main===module)run(createInterface({input:process.stdin})).catch(()=>{process.exitCode=1});
