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
// Separate reference probe. Do not change the desktop actor or supply labels.
const independent=[
  '判断插话的含义。输入只是委派文本。只调用一次 route，禁止操作桌面。状态复述、系统提示、问题、矛盾或不明意图用 hold。',
  '明确永久取消任务才用 cancel，等待或暂停工作用 pause，改变目标、指定新内容或增加条件用 revise。这三种 voice 与 work 都为空。',
  '纯附和用 ack，voice 引用整句，work 为空。其余先独立找出两个逐字引用的短语，不能改写或补全。',
  'voice 是让助手停止说话、播报或解释的要求，work 是让原任务继续的要求。两者语序不限。没有的短语填空字符串。',
  '两个短语都存在用 mute。只有 work 且完全未谈语音才用 carry。仅停止发声、含义不清或缺证据用 hold。'
].join('');
async function run(lines,changeFirst=false,separate=false){
  const ask=changeFirst?(prompt,signal)=>query({...prompt,messages:[
    {role:'system',content:separate?independent:changes},...prompt.messages.slice(1)
  ]},signal):query;
  const seen=new Set();
  for await(const input of lines){
    const goal=JSON.parse(input);
    if(typeof goal!=='string'||!goal.trim()||goal.length>2048||seen.has(goal))throw Error('Unexpected input');
    seen.add(goal);
    const start=performance.now(),hash=digest(goal);
    try{
      const r=await interpret({goal,ask,paused:false,overlap:true,proof:true,axes:true,signal:AbortSignal.timeout(8000)});
      console.log(JSON.stringify({hash,changeFirst,separate,...r,ms:Math.round(performance.now()-start)}));
    }catch(e){
      console.log(JSON.stringify({hash,changeFirst,error:e.message.slice(0,90),ms:Math.round(performance.now()-start)}));
    }
  }
}
if(require.main===module)run(createInterface({input:process.stdin}),['--change-first','--separate'].includes(process.argv[2]),process.argv[2]==='--separate').catch(()=>{process.exitCode=1});
module.exports={digest,label};
