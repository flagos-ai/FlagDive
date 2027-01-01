'use strict';
// Static point diagnostic. No input handle or access to scoring regions.
// Supply a clean desktop JPEG and a JSON array of synthetic requests.
const fs=require('node:fs'),{WebSocket}=require('ws');
const {session,toolsFor,resolveInput,interfaceFor}=require('../benchmarks/verified.cjs');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {screenshotLocator}=require('../scripts/x11/owl/locate.cjs');
const {execFileSync}=require('node:child_process');
const [jpeg,requests,start='0',length]=process.argv.slice(2);
const image=fs.readFileSync(jpeg,'base64');
const prompts=JSON.parse(fs.readFileSync(requests,'utf8'));
const offset=Number(start),count=length===undefined?prompts.length-offset:Number(length);
if(!image.startsWith('/9j/')||image.length>699052||!Array.isArray(prompts)||
   !prompts.every(p=>typeof p==='string'&&p.trim()&&p.length<=512)||
   ![offset,count].every(Number.isSafeInteger)||offset<0||count<1||offset+count>prompts.length)
  throw Error('Invalid desktop probe inputs');
const png=execFileSync('python3',['-B','-c',
  'import sys; from benchmarks.verified import locator_png; sys.stdout.write(locator_png(sys.stdin.read()))'],
  {cwd:require('node:path').resolve(__dirname,'..'),input:image,encoding:'utf8',maxBuffer:4000000});
const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
 {perMessageDeflate:false,followRedirects:false,handshakeTimeout:8000,maxPayload:2097152});
async function run(i,arm,createRuntime){
 const split=!!(arm&1),assist=!!(arm&2);
 const row={i,arm,calls:0,applied:0,kind:'none'};
 const cancel=new AbortController();
 const observe=(type,data)=>{
  if(type==='tool_call')row.calls++;
  if(type==='tool.applied')row.applied++;
  if(type==='locator.result')row.lookup=data.elapsed_ms;
 };
 const options=interfaceFor(split?'discrete':'grouped',assist);
 const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',options)}]});
 const actor=session(prompts[i],observe,cancel,transport,4,'bound',options);
 const lookup=screenshotLocator({note:observe,encode:async()=>png,read:async()=>image});
 try{
  await actor.connect();const start=performance.now();
  for(let attempt=1;attempt<=3;attempt++){
   const proposal=await actor.snapshot(image);
   if(!proposal)continue;
   row.first=attempt;
   row.proposal=Math.round(performance.now()-start);
   const {id,name}=proposal;
   row.name=name;
   try{
    await runtime.dispatch({...proposal,model,signal:cancel.signal,execute:async(args,_,authorize)=>{
     const {action,x,y}=await resolveInput({locate:assist&&lookup},proposal,args,image,cancel.signal,authorize);
     Object.assign(row,{kind:action,x,y});
     return {posted:false};
    }});
   }catch(err){if(cancel.signal.aborted)throw err;row.kind=err.message==='target_unconfirmed'?'no_point':'rejected'}
   row.ms=Math.round(performance.now()-start);
   actor.reply(id,{posted:false,status:'dry_run'});break;
  }
  const stats=await actor.finish(image);
  if(stats.errors||row.calls!==row.applied)throw Error('Incomplete');
  console.log(JSON.stringify(row));
 }finally{cancel.abort()}
}
(async()=>{
 const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
 for(let i=offset;i<offset+count;i++)
  for(const n of [0,1,3,2])await run(i,(i+n)%4,createRuntime)
})().catch(e=>{console.error(e.name);process.exitCode=1});
