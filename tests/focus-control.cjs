#!/usr/bin/env node
'use strict';
// Feed isolated, label-free JPEGs to the real focus reader. No actor,
// dispatch path, task goal, fixture labels or desktop connection here.
const {createInterface}=require('node:readline');
const {createHash}=require('node:crypto');
const {WebSocket}=require('ws');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {inspectField}=require('../benchmarks/verified.cjs');

async function run(){
  const transport=()=>new WebSocket('ws://127.0.0.1:51286/v1/realtime?model='+model,
    {perMessageDeflate:false,followRedirects:false,handshakeTimeout:6000,maxPayload:2097152});
  for await(const line of createInterface({input:process.stdin})){
    const [slices,jpeg,...rest]=line.split(' ');
    if(!['1','4','9'].includes(slices)||rest.length||!/^\/9j\/[A-Za-z0-9+/]{0,699046}={0,2}$/.test(jpeg))
      throw Error('invalid control');
    const digest=createHash('sha256').update(jpeg).digest('hex');
    const start=performance.now();
    let sample;
    const role=await inspectField(jpeg,transport,Number(slices),new AbortController().signal,(type,data)=>{
      if(type==='focus.sample')sample=data;
    });
    if(!sample)throw Error('missing reader result');
    console.log(JSON.stringify({digest,slices:Number(slices),role,...sample,ms:Math.round(performance.now()-start)}));
  }
}
run().catch(error=>{console.error(error.name);process.exitCode=1});
