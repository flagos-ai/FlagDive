#!/usr/bin/env node
'use strict';
// No desktop, live grant or input callbacks. Replay only an isolated
// screenshot, never an operator response or a prior model proposal.
const {readFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {WebSocket}=require('ws');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {decide,reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
const {plan}=require('../benchmarks/request-probe.cjs');

async function probe(path,index,mode){
  const bytes=readFileSync(path);
  const digest=createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest,'737aad5f556609361ea3163ce36414e635afb09ee68b8d7377a0d128e3826078');
  assert.ok(['base','cold'].includes(mode));
  const {text,i,passive}=plan().find(row=>String(row.i)===index&&!row.labeled);
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const observation={step:0,jpeg:bytes.toString('base64')};
  const cancel=new AbortController(),row={i,mode,passive,digest,reasons:[],applied:0,calls:0,idle:0};
  const note=(type,data)=>{
    if(type==='tool_call'||type==='argument.rejected')row.calls++;
    if(type==='tool.applied')row.applied++;
    if(type==='no_call')row.idle++;
    if(type==='refused')row.reasons.push(data.status);
    if(type==='decision.restart')row.restart=data.ms_reopen;
  };
  const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
    {perMessageDeflate:false,followRedirects:false,handshakeTimeout:6000,maxPayload:2097152});
  const actor=reviewedSession(text,note,cancel,transport,4,{followup:mode==='cold'?'cold':false,
    matchView:jpeg=>jpeg===observation.jpeg});
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}],note});
  try{
    const start=performance.now();
    await actor.connect();
    const next=await decide({actor,runtime,note,signal:cancel.signal,bound:true,observation,
      step(input){
        assert.equal(row.action,undefined);
        row.action=input.action;
        row.ready_ms=Math.round(performance.now()-start);
        return {type:'not_posted'};
      }});
    assert.equal(next,null);
    const stats=await actor.finish(observation.jpeg);
    assert.equal(stats.errors,0);
    assert.equal(row.applied,row.calls);
    row.elapsed_ms=Math.round(performance.now()-start);
    console.log(JSON.stringify(row));
  }finally{cancel.abort()}
}
if(require.main===module)probe(...process.argv.slice(2)).catch(e=>{console.error(e.name);process.exitCode=1});
