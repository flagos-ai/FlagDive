#!/usr/bin/env node
'use strict';
// The fixture creator and post-session judge are the sole holders of the
// random values. The C controller receives only a video grant and audio.
const fs=require('node:fs');
const path=require('node:path');
const {randomInt,randomBytes,createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const {setTimeout:wait}=require('node:timers/promises');
const {runPixels}=require('../FlagDive/plugins/computer/pixels.cjs');
const {createComputer}=require('../FlagDive/plugins/computer/index.cjs');
const {observePersistence}=require('./write-audit.cjs');
const binary=path.resolve(__dirname,'../.build/SurfaceRTC');
const teardown=path.join(path.dirname(binary),'CloseTrial');
const digest=value=>createHash('sha256').update(value).digest('hex');

async function main(){
  const {values:{out,wav,ackCue,formatRepair,saveInput,materials,boundWrite,checkDraft,commitDraft,revision,group,task,recover,auditDisk,ranker,decisionSocket,direct}}=parseArgs({options:{out:{type:'string'},wav:{type:'string'},
    formatRepair:{type:'boolean'},saveInput:{type:'boolean'},ackCue:{type:'string'},materials:{type:'string'},boundWrite:{type:'boolean'},checkDraft:{type:'boolean'},commitDraft:{type:'boolean'},revision:{type:'string'},direct:{type:'boolean'},
    ranker:{type:'string'},decisionSocket:{type:'string'},
    group:{type:'string'},task:{type:'string'},recover:{type:'boolean'},auditDisk:{type:'boolean'}}});
  if(!out||!wav||!['B','B+','C'].includes(group)||!['file','excerpt','three','reconcile','report','restock'].includes(task))
    throw Error('Use --out NEW_DIR --wav FILE --group B|B+|C --task file|excerpt|three|reconcile|report|restock [--recover] [--auditDisk]');
  const report=task==='report'?require('../bench/reconcile/report.cjs'):null;
  if(report&&group!=='B+')throw Error('The native presentation profile requires B+');
  const restock=task==='restock'?require('../bench/reconcile/restock.cjs'):null;
  if(restock&&(group!=='B+'||boundWrite))throw Error('Use plain B+ for restock');
  if(saveInput&&!(report||restock))throw Error('Exact readback save only supports report and restock');
  const reconcile=task==='reconcile';
  if(materials!==undefined&&!reconcile&&!restock)throw Error('Paired materials require two sources');
  const fixture=reconcile?require('../bench/reconcile/fixture.cjs'):restock;
  const tables=fixture?.material(materials===undefined?undefined:JSON.parse(fs.readFileSync(materials,'utf8')));
  if(formatRepair&&!commitDraft&&!(restock&&saveInput))throw Error('Formatting needs an audited, single-turn save');
  if(commitDraft&&(!checkDraft||!reconcile))throw Error('Commit requires the checked reconciliation arm');
  if(checkDraft&&!boundWrite)throw Error('Use --checkDraft with --boundWrite');
  if(boundWrite&&(group!=='B+'||report||ranker||direct||(recover&&!(checkDraft&&reconcile))))
    throw Error('Bound writes require plain B+ or checked recovery');
  if(ackCue!==undefined&&(!commitDraft||recover))throw Error('ACK cue requires checked commit without replay');
  const cue=ackCue===undefined?null:fs.readFileSync(ackCue);
  const cuePCM=cue&&require('../FlagDive/solo/presentation.cjs').wavPCM(cue);
  if(cuePCM&&(!cuePCM.length||cuePCM.length>96000))throw Error('Use a cue under three seconds');
  const recoveryArm=reconcile&&recover&&group==='B+'?'original-pcm':undefined;
  if((report||reconcile||restock)&&(!auditDisk||ranker||direct||(recover&&!recoveryArm)))
    throw Error('Use --auditDisk without rankers. Only B+ reconciliation supports a separate recovery arm.');
  if(revision!==undefined&&!report)throw Error('Revision audio requires --task report');
  const update=revision!==undefined?fs.readFileSync(revision):null;
  const pcm=update&&require('../FlagDive/solo/presentation.cjs').wavPCM(update);
  if(pcm?.length>320000)throw Error('Revision must be at most ten seconds');
  const audio=fs.readFileSync(wav);
  fs.accessSync(teardown,fs.constants.X_OK);
  if(direct&&(group!=='B+'||ranker!==undefined))throw Error('Use --direct only with unranked B+');
  if(ranker!==undefined||decisionSocket!==undefined){
    if(group!=='B+'||!['bison','glide'].includes(ranker)||!decisionSocket||!path.isAbsolute(decisionSocket)
       ||!fs.lstatSync(decisionSocket).isSocket())throw Error('Use B+ with --ranker bison|glide --decisionSocket /path/to/socket');
  }
  require('../FlagDive/solo/presentation.cjs').wavPCM(audio);
  process.umask(0o077);fs.mkdirSync(out);
  const root=fs.realpathSync(out),tag=randomBytes(5).toString('hex');
  const draft=path.join(root,'Draft-'+tag+'.txt'),folder=path.join(root,'Inputs-'+tag);
  const file='Sample-'+randomInt(1000,10000)+'.txt',source=path.join(folder,file);
  const code=String(randomInt(100000,1000000)),label='Note-'+randomInt(1000,10000);
  const page=path.join(root,'Web-'+tag+'.html'),title='Web-'+tag;
  const manifest=path.join(root,'grants.json');
  const targets={draft:{app:'com.apple.TextEdit',path:draft},finder:{app:'com.apple.finder',path:folder},
    source:{app:'com.apple.TextEdit',path:source},page:{app:'com.apple.Safari',path:page}};
  fs.mkdirSync(folder);fs.writeFileSync(draft,'');
  const lines=['订单号：'+randomInt(1000000,10000000),'有效期：'+randomInt(10,90)+'天'];
  lines.splice(randomInt(3),0,'领取码：'+code);
  fs.writeFileSync(source,task==='excerpt'?lines.join('\n'):'Test fixture\n');
  if(task==='three')fs.writeFileSync(page,'<!doctype html><meta charset=utf-8><title>'+title+
    '</title><p style="margin:180px 0 0 340px;font-size:28px">'+label+'</p>');
  const sheet=report?.sheet();
  if(tables||report){
    if(tables)fs.writeFileSync(source,tables.source);
    fs.writeFileSync(page,'<!doctype html><meta charset=utf-8><title>'+title+
      '</title><pre style="margin:152px 0 0 340px;font:22px/1.5 monospace">'+(sheet??tables.ledger)+'</pre>');
  }
  const original=(tables||report)?[source,page].map(file=>digest(fs.readFileSync(file))):null;
  const grants=[];
  async function open(kind,signal){
    signal.throwIfAborted();
    const t=targets[kind];
    execFileSync('/usr/bin/open',['-b',t.app,t.path],{timeout:6000});
    for(let i=0;i<10;i++){
      // Once Launch Services accepts an open, let its window appear for safe teardown.
      await wait(270);
      try{
        const g=JSON.parse(execFileSync(binary,['--bind-pixels',kind,kind==='page'?title:path.basename(t.path)],
          {timeout:2500,stdio:['ignore','pipe','ignore']}));
        grants.push(g);return g;
      }catch{}
    }
    throw Error('Cannot bind isolated '+kind+' window');
  }
  await require('./trial-lifetime.cjs').withTrialCleanup(runTrial,()=>{
    // Only these newly created paths. Never save or close the application.
    const {status,stdout}=require('node:child_process').spawnSync(teardown,[root,tag,file],
      {encoding:'utf8',timeout:15000});
    fs.writeFileSync(path.join(root,'cleanup.json'),JSON.stringify({ok:status===0,summary:stdout?.trim()}));
    if(status!==0)throw Error('Could not verify window cleanup. Stop before opening the next fixture.');
  },()=>fs.existsSync(path.join(root,'stop')));
  async function runTrial(signal){
  const draftGrant=await open('draft',signal);
  if(task==='excerpt'||tables)grants.push({kind:'source',pid:draftGrant.pid,titleHash:digest(file)});
  if(task==='three'||tables||report)await open('page',signal);
  await open('finder',signal);
  signal.throwIfAborted();
  fs.writeFileSync(manifest,JSON.stringify(grants),{flag:'wx'});
  const start=performance.now();
  const clock=()=>Math.round(performance.now()-start);
  let firstWrite,exported,reopened,draftAudit,released=false;
  const note=(type,data)=>{
    const ms=clock();
    if(type==='revision.release')released=true;
    if(report&&type==='export.verified')exported=data;
    if(report&&type==='report.reopen')reopened=data;
    if(type==='input.sent'&&data.name==='type')firstWrite??=ms;
    if(type==='save.confirmed')data={...data,sha256:digest(fs.readFileSync(draft))};
    fs.appendFileSync(path.join(root,'events.jsonl'),JSON.stringify({type,...data,ms})+'\n');
  };
  let result,serial=0;
  async function read(kind){
    const observer=await createComputer({root,targets:{[kind]:targets[kind]}});
    const r=await observer.dispatch({id:'audit-'+(++serial),model:'read-only',generation:observer.generation,
      name:'readback',args:{target:kind}});
    if(!r.front)throw Error('Background');
    return r;
  }
  {
    note('trial',{task,group,saveInput,formatRepair,ranker,direct,boundWrite,checkDraft,commitDraft,recoveryArm,cue_sha256:cue?digest(cue):undefined,revision_sha256:update?digest(update):undefined,wav_sha256:digest(audio)});
    const observe=group==='B'?async kind=>{
      const row=await read(kind);
      note('ax.observe',{kind});
      return row.elements.filter(e=>e.text||e.editable).map(e=>({role:e.role,text:e.text,editable:e.editable}));
    }:undefined;
    const granted=scope=>({...targets[scope],scope,pin:grants.find(g=>g.kind===scope)});
    const terminal=report?.terminal(root,note,async()=>{
      if(firstWrite===undefined)return;
      const row=await read('draft');
      draftAudit=row.text;
      note('report.draft',{sha256:digest(draftAudit)});
    });
    const scoped=group==='B+'?{root,direct,boundWrite,checkDraft,commitDraft,formatRepair,terminal,rank:ranker&&require('../FlagDive/plugins/computer/ranker.cjs').createRanker(ranker,decisionSocket,note),targets:{
      finder:{...granted('finder'),...(grants.some(g=>g.kind==='source')?{openText:[file]}:{})},
      ...(grants.some(g=>g.kind==='page')?{safari:granted('page')}:{}),
      textedit:{...granted('draft'),write:true,initial:'',save:commitDraft||saveInput}
    }}:undefined;
    const intervention=pcm&&require('../bench/reconcile/intervention.cjs').intervention(pcm,note);

    result=await runPixels({manifest,cuePCM,interruption:intervention,observe,scoped,recover,wav:audio,note,signal});
  }
  signal.throwIfAborted();
  // No judge values are returned to any model, even on failure.
  const intact=!original||[source,page].every((file,i)=>digest(fs.readFileSync(file))===original[i]);
  const expected=restock?restock.expected(tables):report?report.expected(sheet,!!update):tables?require('../bench/reconcile/fixture.cjs').reconcile(tables.source,tables.ledger):task==='file'?file:task==='three'?file+' '+label:code;
  let value,blocked=false;
  // Closing Keynote can leave the previous app offstage. For the two-output
  // profile, audit TextEdit immediately before the model's app transition.
  try{value=draftAudit??(await read('draft')).text}catch{blocked=true}
  let deckOK=false;
  if(report&&exported?.ok&&reopened?.reopened){
    const slide=reopened.slide;
    deckOK=slide.title==='审核结果'&&slide.body===expected&&reopened.editable===2&&reopened.extra===0;
  }
  const judge={group,task,...(report?{deckOK}:{}),matched:value===expected,blocked,empty:value==='',expected,actual:value,
    ...(original?{intact}:{}),verified:(!update||released)&&(!report||deckOK)&&intact&&value===expected&&result.stats.errors===0&&!signal.aborted};
  note('judge',judge);console.log(JSON.stringify({...result,...judge}));
  // TextEdit can defer autosave until it loses focus. Measure both states
  // after disconnection and the independent foreground read, in every arm.
  if(auditDisk&&!signal.aborted){
    const matches=()=>fs.readFileSync(draft).equals(Buffer.from(expected));
    const record={before:matches(),blur:!blocked&&draftAudit===undefined,ms:Math.round(performance.now()-start)};
    if(record.blur)execFileSync('/usr/bin/open',['-b',targets.finder.app,folder],{timeout:6000});
    await wait(1500,null,{signal});
    record.after=matches();
    // Preserve the historical score. Add a second metric with the same
    // deadline relative to the posted input regardless of controller stop.
    if(judge.verified&&!blocked){
      record.write=await observePersistence({posted:firstWrite,clock,read:matches,signal});
    }
    // Freeze the disk outcome before any close can cause an autosave.
    while(firstWrite!=null&&!signal.aborted&&clock()-firstWrite<60000&&
        fs.readFileSync(draft).length===0)await wait(250,null,{signal});
    signal.throwIfAborted();
    record.beforeClose={exact:matches(),ms:clock()};
    fs.writeFileSync(path.join(root,'disk.json'),JSON.stringify(record),{flag:'wx'});
    if(!record.after)process.exitCode=1;
  }
  if(!judge.verified)process.exitCode=1;
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
