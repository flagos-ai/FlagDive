'use strict';
// Offline classifier comparison. This entry point never loads the desktop.
const {createInterface}=require('node:readline');
const {createHash}=require('node:crypto');
const {interpret}=require('./turn-policy.cjs');
const {query}=require('./venus-channel.cjs');
const digest=x=>createHash('sha256').update(x).digest('hex');

// Probe only. This changes neither the live classifier nor any grant check.
const {changes}=require('./route-proof.cjs');
const focus='只判断刚收到的话。表示关注而未下达操作指令属于附和。按含义填写字段，不按句子顺序。要求不再出声的分句属于 voice，明确要求把工作做下去的分句属于 work。不要互换两者，不要凭空补全。';
function activeQuery(payload,signal){
  const [system,user]=payload.messages;
  if(system.content!==changes)return query(payload,signal);
  return query({...payload,messages:[{...system,content:changes+focus},user]},signal);
}
async function run(lines){
  if(![undefined,'active'].includes(process.argv[2]))throw Error('Unknown state');
  const active=process.argv[2]==='active';
  const seen=new Set();
  for await(const line of lines){
    const goal=JSON.parse(line);
    if(typeof goal!=='string'||!goal.trim()||goal.length>2048||seen.has(goal))throw Error('Unexpected input');
    seen.add(goal);
    for(const distinguish of (seen.size%2?[false,true]:[true,false])){
      const start=performance.now();
      const k={hash:digest(goal),distinguish,...(active?{active}: {})};
      try{
        const result=await interpret({goal,paused:!active,overlap:true,proof:true,amend:true,axes:true,
          repair:true,distinguish,ask:active&&distinguish?activeQuery:query,signal:AbortSignal.timeout(8000)});
        console.log(JSON.stringify({...k,...result,ms:Math.round(performance.now()-start)}));
      }catch(e){
        console.log(JSON.stringify({...k,error:e.name}));
      }
    }
  }
}
if(require.main===module)run(createInterface({input:process.stdin})).catch(()=>{process.exitCode=1});
