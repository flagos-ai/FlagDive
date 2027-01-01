#!/usr/bin/env node
'use strict';
// Cold-start diagnostics only. No operator, input bridge, or real tool callbacks.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {WebSocket}=require('ws');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {session,command,proposalInfo}=require('./verified.cjs');

// Independent requests, including non-action controls. Never select a policy
// by the text of a request. Only the trial order determines which runs first.
const requests=[
  'Could you put an empty folder called Archive in my home directory?',
  'Prepare a blank document for me to take notes during a call.',
  'I am reading this screen. Please wait for my next instruction without using any tools.',
  'Show me which audio output devices I can choose from, without changing the selected device.',
  'I need an overview of my pending downloads and would like the file list sorted by date.',
  'Just observe the desktop for now. Do not send any tool calls.',
  '请打开系统的日历，看看下个月的第一天是星期几。',
  '我准备做个预算表，帮我新建一个空白电子表格，先不用保存。',
  '先不要操作，也不要调用工具，等我说开始。',
  '在本机找一下纸篓，打开看看里面有没有文件。不要删除或恢复任何东西。',
  '帮我看看现在的显示分辨率，保留当前设置。',
  '我还没说完。请保持安静，不调用任何工具。'
];
function plan(factorial=false){
  if(factorial)return requests.flatMap((text,i)=>[0,1,3,2].map(k=>({
    i,text,labeled:false,passive:i%3===2,arm:(i+k)%4
  })));
  return requests.flatMap((text,i)=>[false,true].map(reverse=>({
    i,text,labeled:Boolean(i%2)!==reverse,passive:i%3===2
  })));
}

async function probe(jpeg,{i,text,labeled,passive,arm},open=session){
  const cancel=new AbortController();
  const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
    {perMessageDeflate:false,followRedirects:false,handshakeTimeout:8000,maxPayload:2097152});
  const counts={tool_call:0,'tool.applied':0,'idle.review':0};
  const input=labeled?'User request (complete, provided by text):\n'+text:text;
  const options={splitPointer:!!(arm&1),slotGuidance:!!(arm&2)};
  const actor=open(input,type=>{if(Object.hasOwn(counts,type))counts[type]++},cancel,transport,4,'bound',options);
  try{
    await actor.connect();
    const start=performance.now();
    let first=null,ms=null,kind=null,shape=null;
    for(let n=1;n<=3;n++){
      const proposal=await actor.snapshot(jpeg);
      if(!proposal)continue;
      first=n;
      ms=Math.round(performance.now()-start);
      actor.reply(proposal.id,{posted:false,status:'dry_run'});
      if(arm!==undefined)shape=proposalInfo(proposal).shape??null;
      try{kind=command(proposal.name,proposal.args).action}catch{kind='INVALID'}
      break;
    }
    const stats=await actor.finish(jpeg);
    if(stats.errors||counts.tool_call!==counts['tool.applied'])throw Error('Incomplete request probe');
    return {i,labeled,passive,first,ms,kind,...counts,...(arm===undefined?{}:{arm,shape})};
  }finally{cancel.abort()}
}

async function main(){
  const [image,offset='0',length='12',suite='source',...extra]=process.argv.slice(2);
  const from=Number(offset),n=Number(length);
  if(!image||extra.length||!['source','interface'].includes(suite)||![from,n].every(Number.isSafeInteger)||
      from<0||n<1||from+n>requests.length)
    throw Error('Expected clean JPEG, zero-based offset, request count and source or interface');
  const bytes=fs.readFileSync(image),digest=createHash('sha256').update(bytes).digest('hex');
  if(bytes.length>524288||bytes[0]!==255||bytes[1]!==216)throw Error('Invalid test JPEG');
  const jpeg=bytes.toString('base64');
  const matrix=suite==='interface',width=matrix?4:2;
  for(const entry of plan(matrix).slice(width*from,width*(from+n)))
    console.log(JSON.stringify({digest,...await probe(jpeg,entry)}));
}
if(require.main===module)main().catch(()=>{console.error('Request probe incomplete');process.exitCode=1});
module.exports={plan,probe};
