'use strict';
// Route-only diagnostic. Only previously closed goals enter Venus.
// The actor has no Pi runtime or device handle in this process.
const {interpret}=require('./turn-policy.cjs');
const {createInterface}=require('node:readline');

async function probe(lines,ask){
  for await(const line of lines){
    const {goal,paused}=JSON.parse(line);
    if(typeof goal!=='string'||!goal.trim()||typeof paused!=='boolean')throw Error('Missing delegation');
    const start=performance.now();
    try{
      const {intent,usage}=await interpret({goal,paused,scope:true,signal:AbortSignal.timeout(2500),ask});
      console.log(JSON.stringify({intent,ms:Math.round(performance.now()-start),usage}));
    }catch{
      console.log(JSON.stringify({intent:'error',ms:Math.round(performance.now()-start)}));
    }
  }
}
if(require.main===module)probe(createInterface({input:process.stdin})).catch(()=>{process.exitCode=1});
module.exports={probe};
