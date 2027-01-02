'use strict';
// No input driver. Check that re-presenting a passive request stays quiet.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {WebSocket}=require('ws');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {session}=require('../benchmarks/verified.cjs');
const {OpeningDecision}=require('../FlagDive/plugins/computer/opening.cjs');
const {plan}=require('../benchmarks/request-probe.cjs');

async function testOne({i,text},jpeg){
  const cancel=new AbortController(),calls=[],events={};
  const note=type=>{events[type]=(events[type]??0)+1};
  const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
    {perMessageDeflate:false,followRedirects:false,handshakeTimeout:6000,maxPayload:2097152});
  const open=splitPointer=>session(text,note,cancel,transport,4,'bound',{splitPointer});
  let actor=open(false);
  const opening=new OpeningDecision({signal:cancel.signal,note,match:async s=>s===jpeg,
    async replace(){actor=open(true);await actor.connect();return {actor}}});
  async function observe(){
    const p=await actor.snapshot(jpeg);
    if(p){
      calls.push(p.name);
      actor.reply(p.id,{posted:false,status:'dry_run'});
    }
  }
  try{
    await actor.connect();
    for(let j=0;j<3&&!calls.length;j++)await observe();
    if(!calls.length&&await opening.renew(actor,{type:'observation',step:0,jpeg}))await observe();
    const stats=await actor.finish(jpeg);
    assert.equal(stats.errors,0);
    return {i,calls,events};
  }finally{cancel.abort()}
}
async function main(path,repeats){
  assert.match(repeats,/^[1-5]$/);
  const jpeg=fs.readFileSync(path).toString('base64');
  assert.ok(jpeg.startsWith('/9j/')&&jpeg.length<=699052);
  const items=plan().filter(row=>row.passive&&!row.labeled);
  for(let round=0;round<Number(repeats);round++)
    for(const entry of items)console.log(JSON.stringify({round,...await testOne(entry,jpeg)}));
}
main(...process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
