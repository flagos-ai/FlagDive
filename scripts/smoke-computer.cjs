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

async function main(review=false){
  const {values:{out,browser,wav,brief,excerpt,replace,planner:model,'plan-brief':synopsis,'action-only':actionOnly,'stall-only':stallOnly}}=parseArgs({options:{out:{type:'string'},browser:{type:'boolean'},
    ...(review?{planner:{type:'string'},'plan-brief':{type:'string'},'action-only':{type:'boolean'},'stall-only':{type:'boolean'}}:{}),
    wav:{type:'string'},brief:{type:'string'},excerpt:{type:'boolean'},replace:{type:'boolean'}}});
  if(review){
    if(!model||!synopsis||!wav)throw Error('--planner requires --plan-brief and a speech task');
  }
  if(replace&&(!wav||excerpt))throw Error('--replace requires --wav and --brief and excludes --excerpt');
  if(excerpt&&(browser||!wav))throw Error('--excerpt requires --wav and no --browser');
  if(Boolean(wav)!==Boolean(brief))throw Error('Supply both --wav and --brief, or neither');
  if(!out)throw Error('Use --out NEW_DIRECTORY [--browser]');
  process.umask(0o077);
  fs.mkdirSync(out);
  const root=fs.realpathSync(out);
  const filename='Sample-'+randomInt(1000,10000)+'.txt';
  const token='Note-'+randomInt(1000,10000);
  const inbox=path.join(root,'Inbox'),doc=path.join(root,'Draft.txt'),page=path.join(root,'Source.html');
  if(!replace)fs.mkdirSync(inbox);
  const code=String(randomInt(100000,1000000));
  const lines=['订单号：'+randomInt(1000000,10000000),'领取码：'+code,'有效期：'+randomInt(10,90)+'天'];
  if(excerpt){
    for(let i=lines.length-1;i>0;i--){
      const j=randomInt(0,i+1);
      [lines[i],lines[j]]=[lines[j],lines[i]];
    }
  }
  if(!replace)fs.writeFileSync(path.join(inbox,filename),excerpt?lines.join('\n'):'Test fixture\n');
  const seed=['📂 项目 '+randomInt(1000,10000),'复核人：小林','地点：'+randomInt(1,10)+' 号楼','备注：保留原始编号 '+code];
  seed.splice(randomInt(1,seed.length),0,browser?'标记：待填写':'进度：待确认');
  const initial=replace?seed.join('\n'):'';
  fs.writeFileSync(doc,initial);
  const targets={inbox:{app:'com.apple.finder',path:inbox,click:!wav},
    draft:{app:'com.apple.TextEdit',path:doc,write:true,initial:''}};
  if(replace){
    delete targets.inbox;
    targets.draft={app:'com.apple.TextEdit',path:doc,replace:true,initial};
    fs.writeFileSync(path.join(root,'Before.txt'),initial,{flag:'wx'});
  }
  if(excerpt)targets.inbox.openText=[filename];
  if(browser){
    fs.writeFileSync(page,'<!doctype html><meta charset=utf-8><title>FlagDive AX</title><p>'+token+'</p>');
    targets.page={app:'com.apple.Safari',path:page};
  }
  const now=performance.now();
  const note=(type,data)=>fs.appendFileSync(path.join(root,'events.jsonl'),
    JSON.stringify({type,...data,ms:Math.round(performance.now()-now)})+'\n');
  if(excerpt)note('fixture.excerpt',{});
  if(replace)note('fixture.replace',{});
  const planner=model?require('../FlagDive/solo/plan-review.cjs').createPlanReview({
    model,stallOnly,brief:synopsis,targets:Object.keys(targets),note}):undefined;
  const started=process.cpuUsage();
  // Never forward provider credentials to native helpers or the RTC subprocess.
  delete process.env.FLAGDIVE_PLANNER_KEY;
  const sessionAX=require('../FlagDive/plugins/computer/native-session.cjs').nativeSession(root);
  try{
    const pc=await createComputer({root,targets,note,planner,invoke:sessionAX.invoke});
    await run({pc,root,targets,note,planner,actionOnly,now,started,browser,wav,brief,excerpt,replace,initial,token,filename,code});
  }finally{sessionAX.close()}
}

async function run({pc,root,targets,note,planner,actionOnly,now,started,browser,wav,brief,excerpt,replace,initial,token,filename,code}){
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
  if(!replace)await open('inbox');
  if(wav){
    const {runComputer}=require('../FlagDive/plugins/computer/session.cjs');
    const controller=new AbortController();
    const stop=()=>controller.abort();
    const check=setInterval(()=>{if(fs.existsSync(path.join(root,'stop')))stop()},100);
    process.once('SIGINT',stop);
    try{
      if(browser)await open('page');
      const labels={inbox:'访达',draft:excerpt?'文本编辑空白文稿':'文本编辑'};
      if(replace){delete labels.inbox;labels.draft='文本编辑'}
      if(browser)labels.page='Safari';
      const session=await runComputer({pc,planner,actionOnly,brief,wav:fs.readFileSync(wav),targets:labels,signal:controller.signal,note,recover:true});
      controller.signal.throwIfAborted();
      const after=await call('readback','draft');
      controller.signal.throwIfAborted();
      const expected=replace?(browser?initial.replace('待填写',token):initial.replace('待确认','已确认')):
        excerpt?code:browser?filename+' '+token:filename;
      const verified=after.front&&after.text===expected;
      const result={verified,source:'AX',harness:'pi',model:'MiniCPM-o-5_5',browser:!!browser,excerpt:!!excerpt,replace:!!replace,
        group:planner?.group??'solo',plannerRequests:planner?.requests??0,attempts:session.attempts,
        host_cpu_us:process.cpuUsage(started),host_max_rss_kib:process.resourceUsage().maxRSS,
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
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={main};
