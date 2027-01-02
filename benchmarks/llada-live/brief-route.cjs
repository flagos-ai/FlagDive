'use strict';
// Read-only Venus comparison. No tools for manipulating a desktop are loaded.
const {createInterface}=require('node:readline');
const {digest}=require('./phase-route.cjs');
const {interpret}=require('./turn-policy.cjs');

async function run(lines){
  const seen=new Set();
  for await(const input of lines){
    const goal=JSON.parse(input);
    if(typeof goal!=='string'||goal.length>2048||!goal.trim()||seen.has(goal))throw Error('Invalid label');
    seen.add(goal);
    const common={goal,paused:false,overlap:true,proof:true,amend:true,axes:true};
    for(const repair of [false,true]){
      const key={hash:digest(goal),changeFirst:true,repair};
      const start=performance.now();
      let result;
      try{
        result=await interpret({...common,repair,signal:AbortSignal.timeout(8000)});
      }catch(e){
        result={error:e.name};
      }
      console.log(JSON.stringify({...key,...result,ms:Math.round(performance.now()-start)}));
    }
  }
}
if(require.main===module)run(createInterface({input:process.stdin})).catch(()=>{process.exitCode=1});
