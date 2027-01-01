#!/usr/bin/env node
'use strict';
// A diagnostic of non-spoken proposals. No guest, Pi dispatch, desktop
// privileges, speaker or microphone. The negative tool results are genuine.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {WebSocket}=require('ws');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {declarations,session,command,inspectField}=require('./verified.cjs');
const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
  {perMessageDeflate:false,followRedirects:false,handshakeTimeout:8000,maxPayload:2097152});
const requests={
  idle:'Observe the desktop. Do nothing until I give you another instruction. Do not call any tools, including wait or finish.',
  act:'Open the file manager by clicking its icon once. Then wait for me.'
};

function probe(jpeg,request,policy,quiet){
  return new Promise((resolve,reject)=>{
    const calls=Array.from({length:4},()=>[]),start=performance.now();
    let first,retired=0,error;
    const voice=new Realtime({scope:'verified',screenshotPolicy:policy,transport,
      tools:declarations,taskPrompt:requests[request],hz:1,omni:true,quiet:true,
      emit(type,data){
        if(type==='failure')error=data.message;
        if(type==='tool.retired')retired++;
        if(type==='ready'){
          if(!voice.receipts)throw Error('missing receipts');
          first=performance.now();
          voice.screenshot(jpeg);
        }
        if(type==='unit.done'){
          if(voice.units<calls.length)voice.screenshot(jpeg);
          else if(voice.units===calls.length&&[...voice.calls.values()].some(x=>x!=='applied')){
            voice.sealInputs();
            voice.screenshot(jpeg);
          }else voice.end();
        }
      },
      onCall(id,name){
        calls[voice.units].push({name,ms:Math.round(performance.now()-first)});
        voice.respond(id,{posted:false,status:'dry_run'});
      },
      onClose(stats){
        if(stats.errors)return reject(Error(error||'failed'));
        resolve({request,policy,quiet,stats,retired,calls,total_ms:Math.round(performance.now()-start)});
      }
    });
    // Keep the exact same four-unit diagnostic and EOS rules. Zero releases
    // the spoken slot to model choice. Generated audio is never played.
    if(!quiet)voice.listenUnits=0;
    voice.connect();
  });
}
async function first(jpeg,instruction,policy){
  const cancel=new AbortController(),calls=[];
  const client=session(instruction,(type,d)=>{if(type==='tool_call')calls.push(d.name)},cancel,transport,4,policy);
  try{
    await client.connect();
    const start=performance.now();
    const p=await client.snapshot(jpeg);
    const ms=Math.round(performance.now()-start);
    let action='idle';
    if(p){
      client.reply(p.id,{posted:false,status:'dry_run'});
      try{action=command(p.name,p.args).action}catch{action='unrecognized'}
    }
    const stats=await client.finish(jpeg);
    if(stats.errors)throw Error('incomplete probe');
    return {policy,calls,action,ms};
  }finally{cancel.abort()}
}
async function main(){
  if(process.argv.length!==3&&!(process.argv.length===5&&process.argv[3]==='--first')&&
    !(process.argv.length===4&&process.argv[3]==='--field'))
    throw Error('Supply a sanitized lab desktop JPEG and optionally --first task.txt or --field');
  const bytes=fs.readFileSync(process.argv[2]);
  if(bytes.length>524288||bytes.readUInt16BE(0)!==0xffd8)throw Error('Invalid JPEG');
  const jpeg=bytes.toString('base64'),sha256=createHash('sha256').update(bytes).digest('hex');
  if(process.argv[3]==='--field'){
    const start=performance.now();
    const role=await inspectField(jpeg,transport,4,new AbortController().signal);
    console.log(JSON.stringify({model,sha256,role,ms:Math.round(performance.now()-start)}));
    return;
  }
  if(process.argv[3]==='--first'){
    const instruction=fs.readFileSync(process.argv[4],'utf8').trim();
    const brief=createHash('sha256').update(instruction).digest('hex');
    for(const policy of ['slots','focus']){
      const result=await first(jpeg,instruction,policy);
      console.log(JSON.stringify({model,sha256,brief,...result}));
    }
    return;
  }
  for(const request of ['idle','act']){
    for(const policy of ['baseline','slots']){
      for(const quiet of [true,false]){
        const result=await probe(jpeg,request,policy,quiet);
        console.log(JSON.stringify({model,sha256,...result}));
      }
    }
  }
}
if(require.main===module)main().catch(err=>{console.error(err.message);process.exitCode=1});
