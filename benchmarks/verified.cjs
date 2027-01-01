#!/usr/bin/env node
'use strict';
// The operator owns setup, step and judge. The session sees only a task
// and the screenshot at each step. No live feed, evaluator hints or ASR.
const fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {WebSocket}=require('ws');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {tool,point,InputGuard}=require('./actions.cjs');
const target={point:'x,y normalized from 0,0 (top left) to 1000,1000 (bottom right).'};
const mouse={click:'CLICK',double_click:'DOUBLE_CLICK',right_click:'RIGHT_CLICK',move:'MOVE_TO',drag_to:'DRAG_TO'};
const declarations=[
  tool('click','Single left click.',target),
  tool('double_click','Double click.',target),
  tool('right_click','Open a context menu.',target),
  tool('move','Move pointer without clicking.',target),
  tool('drag_to','Drag from the current pointer to this point.',target),
  tool('key','Press a key or shortcut.',{key:'Key name, e.g. enter, tab, esc, down, or ctrl+s.'}),
  tool('type','Type printable ASCII, max 256 characters.',{text:'Literal text.'}),
  tool('scroll','Scroll at pointer.',{dy:'Signed number of ticks from -12 to 12. Positive means up.'}),
  tool('wait','Wait for the screen to update.'),
  tool('finish','Stop after checking the result.'),
  tool('fail','Stop if the task is impossible.')
];
function toolsFor(policy){
  if(policy!=='focus')return declarations;
  const key=tool('key','Use a standard shortcut in the active application or press one key.',
    {key:'Linux shortcut or key, e.g. ctrl+f, ctrl+shift+p, enter, tab or esc.'});
  const pointer=tool('pointer','Use a mouse when no reliable shortcut is available.',
    {kind:'click, double_click, right_click, move or drag_to.',...target});
  return [key,...declarations.filter(t=>['type','wait','finish','fail','scroll'].includes(t.name)),pointer];
}
function command(name,args){
  if(name==='pointer'){
    if(typeof args.kind!=='string'||!Object.hasOwn(mouse,args.kind))throw Error('invalid pointer kind');
    name=args.kind;
  }
  if(Object.hasOwn(mouse,name)){
    const [x,y]=point(args.point,1920,1080);
    return {action:mouse[name],x,y};
  }
  if(name==='key'){
    const keys=args.key.toLowerCase().split('+');
    if(/^(?:(?:ctrl|shift|alt)\+){0,2}(?:[a-z0-9]|left|right|up|down|enter|space|backspace|tab|esc|delete|home|end|pageup|pagedown|f[1-9]|f1[01])$/.test(keys.join('+'))&&
      !(keys.includes('alt')&&(keys.includes('ctrl')||keys.includes('f2'))))
      return keys.length===1?{action:'PRESS',key:keys[0]}:{action:'HOTKEY',keys};
  }
  if(name==='type'&&/^[ -~]{1,256}$/.test(args.text))return {action:'TYPING',text:args.text};
  if(name==='scroll'&&/^[+-]?(?:[1-9]|1[012])$/.test(args.dy))return {action:'SCROLL',dy:Number(args.dy)};
  if(['finish','fail','wait'].includes(name))return {action:name==='finish'?'DONE':name.toUpperCase()};
  throw Error('invalid input');
}

// Keep a bounded history of write attempts inside this task only. A tooltip,
// a new notification or another click at the same point is not a new field.
// This prevents retries. It cannot identify the foreground app from pixels.
class WriteFence {
  recent=[];
  check(input){
    if(input.action!=='TYPING')return;
    if(this.recent.some(write=>write.text===input.text&&(!this.point||!write.point||
      Math.hypot(this.point.x-write.point.x,this.point.y-write.point.y)<=8)))
      throw Error('duplicate_input_check_focus');
  }
  record(input,changed){
    if(input.action==='TYPING'){
      this.recent.push({text:input.text,point:this.point});
      if(this.recent.length>4)this.recent.shift();
    }else if(changed&&input.action.endsWith('CLICK')){
      if(!this.point)this.recent=this.recent.filter(w=>w.point);
      this.point={x:input.x,y:input.y};
    }else if(changed&&input.action==='PRESS'&&input.key==='tab'){
      this.point=undefined;
      this.recent=[];
    }
  }
}

function session(instruction,note,cancel,transport,screenshotSlices,screenshotPolicy){
  let next=Promise.withResolvers(),candidate,summary;
  const closed=Promise.withResolvers();
  const voice=new Realtime({scope:'verified',taskPrompt:instruction,tools:toolsFor(screenshotPolicy),transport,
    hz:1,quiet:true,omni:true,screenshotSlices,screenshotPolicy,
    emit(type,data){
      if(!['wire','text'].includes(type))note(type,type==='tool_call'?{id:data.id,name:data.name}:data);
      if(type==='ready'||type==='unit.done')next.resolve();
    },
    onCall(id,name,args){
      if(candidate)voice.respond(id,{posted:false,status:'one_action_per_step'});
      else candidate={id,name,args};
    },
    onClose(stats){
      summary=stats;
      note('closed',stats);
      if(stats.errors)cancel.abort(Error('model connection ended'));
      next.resolve();
      closed.resolve(stats);
    }
  });
  cancel.signal.addEventListener('abort',()=>voice.close('cancelled'),{once:true});
  async function snapshot(jpeg){
    cancel.signal.throwIfAborted();
    next=Promise.withResolvers();
    candidate=null;
    voice.screenshot(jpeg);
    await next.promise;
    cancel.signal.throwIfAborted();
    return candidate;
  }
  return {
    async connect(){
      voice.connect();
      await next.promise;
      cancel.signal.throwIfAborted();
      if(!voice.receipts)throw Error('explicit tool receipts required');
    },
    snapshot,
    reply:(id,facts)=>voice.respond(id,facts),
    async finish(jpeg){
      if(!summary){
        voice.sealInputs();
        if([...voice.calls.values()].some(v=>v!=='applied'))await snapshot(jpeg);
        voice.end();
      }
      return closed.promise;
    }
  };
}

async function decide({actor,runtime,signal,observation,step,note,guard,writes}){
  for(let attempt=1;attempt<=3;attempt++){
    const proposal=await actor.snapshot(observation.jpeg);
    if(!proposal){note('no_call',{step:observation.step,attempt});continue}
    let posted=false,next;
    try{
      const facts=await runtime.dispatch({...proposal,signal,model,execute:async args=>{
        const input=command(proposal.name,args);
        writes?.check(input);
        // Only pointer clicks use the no-effect budget. Waiting can be
        // necessary, and scrolling or typing can have invisible effects.
        const click=input.action.endsWith('CLICK');
        const before={stamp:observation.jpeg};
        if(click)guard?.check(input,before);
        signal.throwIfAborted();
        posted=true;
        next=await step(input);
        const seen=next.type==='observation';
        const changed=seen&&next.jpeg!==before.stamp;
        writes?.record(input,changed);
        // Invalidate the previous scene on every visible transition, even
        // one caused by another kind of input.
        if(guard&&(click||changed))guard.record(input,before,seen?{stamp:next.jpeg}:null);
        return {action:proposal.name==='pointer'?args.kind:proposal.name,posted:true,status:seen?
          (changed?'screen_changed':'screen_unchanged'):'stepped'};
      }});
      actor.reply(proposal.id,facts);
      return next;
    }catch(err){
      if(posted||signal.aborted)throw err; // unknown side effects must never be replayed
      const status=['repeated_without_change','duplicate_input_check_focus'].includes(err.message)?err.message:'invalid_input';
      note('refused',{step:observation.step,status,attempt});
      actor.reply(proposal.id,{posted:false,status});
    }
  }
  return null;
}

async function main(){
  const [key,dir,slices,...rest]=process.argv.slice(2),guest=process.env.FD_GUEST;
  const screenshotSlices=Number(slices??'1');
  const screenshotPolicy=process.env.FD_OSWORLD_POLICY??'baseline';
  if(!['baseline','slots','focus'].includes(screenshotPolicy))throw Error('Invalid screenshot policy');
  const ram=process.env.FD_OSWORLD_RAM??'2560M';
  if(!['2G','2560M','3G','4G'].includes(ram))throw Error('Invalid VM memory profile');
  const operatorHash=require('node:crypto').createHash('sha256')
    .update(fs.readFileSync(path.join(__dirname,'verified.py'))).digest('hex');
  const profile={ram,model,service:'patched',track:'solo',screenshotSlices,screenshotPolicy,writeFence:true,operatorHash};
  const [domain,id]=String(key).split('/');
  if(!dir||rest.length||(slices!==undefined&&!['1','4','9'].includes(slices))||
    !path.isAbsolute(guest||'')||key!==domain+'/'+id||
    !/^[a-z_]+$/.test(domain)||!require('./pilot50.json')[domain]?.includes(id))
    throw Error('Set FD_GUEST and supply an assigned domain/uuid and a fresh directory');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  fs.mkdirSync(dir,{mode:0o700});
  const log=fs.openSync(path.join(dir,'events.jsonl'),'wx',0o600);
  const start=performance.now();
  function note(type,data={}){fs.writeSync(log,JSON.stringify({...data,type,ms:Math.round(performance.now()-start)})+'\n')}
  function audit(obs){
    if(process.env.FD_OSWORLD_AUDIT!=='1')return;
    const filename='step-'+String(obs.step).padStart(2,'0')+'.jpg';
    fs.writeFileSync(path.join(dir,filename),Buffer.from(obs.jpeg,'base64'),{flag:'wx',mode:0o600});
  }
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor(screenshotPolicy)}],note});
  const cancel=new AbortController(),{signal}=cancel;
  const cmd='cd ~/goal1/osworld && echo "'+operatorHash+'  verified.py" | sha256sum --check --status && '+
    'PYTHONPATH=upstream env/bin/python -Bu verified.py Ubuntu.qcow2 --ram '+ram+' --case '+key;
  const child=spawn(guest,[cmd],{stdio:['pipe','pipe',fs.openSync(path.join(dir,'operator.log'),'wx',0o600)]});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const stop=()=>cancel.abort(Error('interrupted'));
  child.on('error',stop);
  child.stdin.on('error',stop);
  signal.addEventListener('abort',()=>child.stdin.end(),{once:true});
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  const timer=setTimeout(stop,600000);
  async function read(){
    const {done,value}=await lines.next();
    if(done||value.length>800000)throw Error('operator unavailable');
    return JSON.parse(value);
  }
  let steps=0,actor;
  let outcome={domain,id,reward:0,steps,status:'error'};
  try{
    note('boot',{domain,id,...profile});
    let obs=await read();
    signal.throwIfAborted();
    if(obs.type!=='observation'||obs.step!==0)throw Error('invalid initial state');
    note('desktop',{audit:process.env.FD_OSWORLD_AUDIT==='1'});
    audit(obs);
    actor=session(obs.instruction,note,cancel,()=>new WebSocket(
      'ws://127.0.0.1:51284/v1/realtime?model='+model,
      {perMessageDeflate:false,followRedirects:false,handshakeTimeout:8000,maxPayload:2097152}),screenshotSlices,screenshotPolicy);
    await actor.connect();
    const guard=new InputGuard(),writes=new WriteFence();
    while(true){
      const next=await decide({actor,runtime,signal,observation:obs,note,guard,writes,step:async input=>{
        note('post',{step:steps,action:input.action,x:input.x,y:input.y,
          shortcut:process.env.FD_OSWORLD_AUDIT==='1'?input.keys?.join('+'):undefined});
        child.stdin.write(JSON.stringify({step:steps,input})+'\n');
        const reply=await read();
        if(reply.step!==steps+1||!['observation','ended'].includes(reply.type))throw Error('unknown action outcome');
        steps++;
        if(reply.type==='observation')audit(reply);
        note('stepped',{step:steps,changed:reply.jpeg?reply.jpeg!==obs.jpeg:undefined});
        return reply;
      }});
      if(!next)child.stdin.write(JSON.stringify({step:steps,stop:true})+'\n');
      if(!next||next.type==='ended')break;
      obs=next;
    }
    child.stdin.end();
    const stats=await actor.finish(obs.jpeg);
    const result=await read();
    if(result.domain!==domain||result.id!==id||result.steps!==steps||!['evaluated','timeout'].includes(result.status))
      throw Error('invalid operator outcome');
    outcome=result;
    if(stats.errors)throw Error('incomplete drain');
  }finally{
    clearTimeout(timer);
    if(!child.stdin.writableEnded)child.stdin.end();
    if(outcome.status==='error')stop();
    outcome.steps=steps;
    outcome.profile=profile;
    note('result',outcome);
    fs.writeFileSync(path.join(dir,'outcome.json'),JSON.stringify(outcome)+'\n',{flag:'wx',mode:0o600});
    console.log(JSON.stringify(outcome));
  }
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={command,declarations,session,decide,WriteFence,toolsFor};
