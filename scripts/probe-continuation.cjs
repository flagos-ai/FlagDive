#!/usr/bin/env node
// Black-box test: the second call must carry a value first revealed by
// the preceding tool. No desktop privileges, delegation, or transcript.
'use strict';
const {parseArgs}=require('node:util');
const {resolve}=require('node:path');
const {readFileSync}=require('node:fs');
const {randomInt}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {RTCTransport,streamRTC}=require('../FlagDive/rtc/transport.cjs');
const {wavPCM}=require('../FlagDive/solo/presentation.cjs');

async function probe(){
  const {values}=parseArgs({options:{wav:{type:'string'},delay:{type:'string',default:'650'},lockstep:{type:'boolean'}}});
  const lag=Number(values.delay);
  if(!values.wav||!Number.isInteger(lag)||lag<0||lag>3000)throw Error('Expected --wav FILE [--delay 0..3000]');
  const pcm=wavPCM(readFileSync(values.wav));
  const tools=[
    {name:'observe',description:'查询工具。调用后返回本次的随机数字。',parameters:{type:'object',properties:{},required:[]}},
    {name:'finish',description:'提交工具。将查询结果中的随机数字原样提交。',parameters:{type:'object',properties:{value:{type:'string'}},required:['value']}}
  ];
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'probe',tools:()=>tools}]});
  const lifetime=new AbortController();
  const start=performance.now();
  let value,first,consumed=false,correct=false,units=0,stopAt=12+Math.ceil(pcm.length/32000),calls=0,applied=0;
  const log=(type,extra={})=>console.log(JSON.stringify({type,ms:Math.round(performance.now()-start),units,...extra}));
  const voice=new Realtime({scope:'pixels',hz:10,tools,
    transport:()=>new RTCTransport({binary:resolve(__dirname,'../.build/SurfaceRTC'),doc:'-',image:'-',test:true,note(){},shown(){}}),
    emit(type,data){
      if(type==='ready')streamRTC({voice,pcm,lockstep:values.lockstep,
        start(){log('start',{lag,lockstep:!!values.lockstep})},finish:n=>n>=stopAt})
        .catch(e=>voice.close(e.message));
      if(type==='fc.boundary')log(type,data);
      if(type==='unit.done')units++;
      if(type==='tool.applied'){
        if(data.id===first)consumed=true;
        applied++;log(type,{applied});
      }
      if(type==='failure')log(type,data);
    },
    async onCall(id,name,args){
      calls++;
      log('call',{name,consumed});
      if(calls>3)return voice.close('Too many calls');
      try{
        const reply=await runtime.dispatch({id,name,args,model,signal:lifetime.signal,execute:async data=>{
          if(name==='observe'&&!first){
            first=id;value=String(randomInt(100000,1000000));
            await delay(lag,null,{signal:lifetime.signal});
            return {ok:true,value};
          }
          if(name==='finish'&&consumed&&data.value===value)correct=true;
          await delay(lag,null,{signal:lifetime.signal});
          return {ok:correct};
        }});
        voice.respond(id,reply);
        if(correct)stopAt=units+3;
      }catch{voice.close('Probe dispatch failed')}
    },
    onClose(stats){
      lifetime.abort();
      const verified=correct&&calls===2&&applied===2&&!stats.errors;
      log('end',{verified,calls,applied,stats});
      if(!verified)process.exitCode=1;
    }});
  voice.connect();
}
probe().catch(e=>{console.error(e.message);process.exitCode=1});
