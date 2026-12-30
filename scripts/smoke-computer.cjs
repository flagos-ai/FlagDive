#!/usr/bin/env node
// Default: offline native integration check. --wav + --brief opt into the
// configured LAN model with isolated AX data and a neutral video plane.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const {randomInt}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {createComputer}=require('../FlagDive/plugins/computer/index.cjs');

async function main(){
  const {values:{out,browser,wav,brief,planner:usePlanner}}=parseArgs({options:{out:{type:'string'},browser:{type:'boolean'},
    wav:{type:'string'},brief:{type:'string'},planner:{type:'boolean'}}});
  if(usePlanner&&!wav)throw Error('--planner requires a model run');
  if(Boolean(wav)!==Boolean(brief))throw Error('Supply both --wav and --brief, or neither');
  if(!out)throw Error('Use --out NEW_DIRECTORY [--browser]');
  process.umask(0o077);
  fs.mkdirSync(out);
  const root=fs.realpathSync(out);
  const filename='Sample-'+randomInt(1000,10000)+'.txt';
  const token='Note-'+randomInt(1000,10000);
  const inbox=path.join(root,'Inbox'),doc=path.join(root,'Draft.txt'),page=path.join(root,'Source.html');
  fs.mkdirSync(inbox);
  fs.writeFileSync(path.join(inbox,filename),'Test fixture\n');
  fs.writeFileSync(doc,'');
  const targets={inbox:{app:'com.apple.finder',path:inbox,click:!wav},
    draft:{app:'com.apple.TextEdit',path:doc,write:true}};
  if(browser){
    fs.writeFileSync(page,'<!doctype html><meta charset=utf-8><title>FlagDive AX</title><p>'+token+'</p>');
    targets.page={app:'com.apple.Safari',path:page};
  }
  const now=performance.now();
  const note=(type,data)=>fs.appendFileSync(path.join(root,'events.jsonl'),
    JSON.stringify({type,...data,ms:Math.round(performance.now()-now)})+'\n');
  const planner=usePlanner?require('../FlagDive/solo/local-planner.cjs').createLocalPlanner({note}):undefined;
  const pc=await createComputer({root,targets,note,planner});
  let serial=0;
  async function call(name,target,extra={}){
    const args={target,...extra},id=String(++serial);
    const result=await pc.dispatch({id,name,args,model:'offline-fixture',generation:pc.generation});
    note('receipt',{name,target,front:result.front});
    return result;
  }
  async function open(target){
    const t=targets[target];
    execFileSync('/usr/bin/open',['-b',t.app,t.path],{timeout:8000});
    let error;
    for(let i=0;i<10;i++){
      await wait(260);
      try{
        const row=await call('observe',target);
        if(row.front)return;
      }catch(e){error=e}
    }
    throw error||Error('New fixture did not appear');
  }
  await open('draft');
  await open('inbox');
  if(wav){
    const {runComputer}=require('../FlagDive/plugins/computer/session.cjs');
    const controller=new AbortController();
    const stop=()=>controller.abort();
    const check=setInterval(()=>{if(fs.existsSync(path.join(root,'stop')))stop()},100);
    process.once('SIGINT',stop);
    try{
      if(browser)await open('page');
      const labels={inbox:'访达',draft:'文本编辑'};
      if(browser)labels.page='Safari';
      const session=await runComputer({pc,brief,wav:fs.readFileSync(wav),targets:labels,signal:controller.signal,note,planner});
      controller.signal.throwIfAborted();
      const after=await call('readback','draft');
      controller.signal.throwIfAborted();
      const verified=after.front&&after.text===(browser?filename+' '+token:filename);
      const result={verified,source:'AX',harness:'pi',model:'MiniCPM-o-5_5',browser:!!browser,
        group:planner?'local-m4':'solo',plannerRequests:planner?.requests??0,
        calls:session.calls,ms:Math.round(performance.now()-now)};
      note('result',result);
      console.log(JSON.stringify(result));
      if(!verified)throw Error('Unmatched text in draft');
    }finally{clearInterval(check);process.off('SIGINT',stop)}
    return;
  }
  const row=(await call('observe','inbox')).elements.find(e=>e.pressable&&e.text.endsWith('.txt'));
  if(!row||row.text!==filename)throw Error('Unique Finder fixture not visible in this view');
  await call('click','inbox',{id:row.id});
  let value=row.text;
  if(browser){
    await open('page');
    const text=(await call('readback','page')).text.trim();
    if(text!==token)throw Error('Unexpected local page');
    value+=' '+text;
  }
  await call('focus','draft');
  const before=await call('observe','draft');
  const editors=before.elements.filter(e=>e.editable);
  if(!before.front||editors.length!==1||editors[0].text!=='')throw Error('Draft no longer empty');
  await call('type','draft',{id:editors[0].id,text:value});
  const after=await call('readback','draft');
  if(!after.front||after.text!==(browser?filename+' '+token:filename))throw Error('Text mismatch');
  const result={verified:true,source:'AX',harness:'pi',model:null,browser:!!browser,
    text:after.text,ms:Math.round(performance.now()-now)};
  note('result',result);
  console.log(JSON.stringify(result));
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
