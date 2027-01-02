#!/usr/bin/env node
'use strict';
// Independent diagnostic only. No upstream data, external sites, profile,
// native keyboard, task result feedback, microphone or visible desktop.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {resolve}=require('node:path');
const {WebSocket}=require('ws');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {InputGuard,ShortcutGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
const {linuxChord}=require('../FlagDive/plugins/computer/key-name.cjs');
const {decide,toolsFor,reviewedSession,WriteFence,inspectOutcome,inspectFinish,inspectValues,typingCheck}=require('../benchmarks/verified.cjs');
const hash=b=>createHash('sha256').update(b).digest('hex');

function form(seed,fixture='checks'){
  const pool='Amber Birch Cobalt Dawn Elm Fir Grove Hazel Ivy Jade Kelp Lime Moss North Olive Pine'.split(' ');
  const order=(names,salt)=>names.map(name=>[hash(seed+salt+name),name]).sort().map(x=>x[1]);
  const labels=order(pool,'layout').slice(0,8);
  if(fixture==='preferences'){
    const groups=[['Theme',['Light','Dark','Sunset','Ocean']],['Text size',['Small','Medium','Large','Extra large']]];
    const targets=groups.map(([name,values])=>order(values,'request-'+name)[0]);
    const instruction='Change the theme to '+targets[0]+' and the text size to '+targets[1]+'.';
    const content='<style>body{margin:64px 9%;font:38px sans-serif;color:#142238}'+
      'fieldset{margin:32px 0;padding:32px}label{display:inline-block;width:24%}'+
      'input{width:32px;height:32px;margin-right:14px}aside{background:#edf4ff;padding:48px}</style>'+
      '<h2>Reader settings</h2><aside hidden>Display preferences</aside>'+
      groups.map(([name,values],i)=>'<fieldset><legend>'+name+'</legend>'+
        order(values,'layout-'+name).map(v=>'<label><input type="radio" name="option'+i+'" value="'+v+'">'+v+'</label>').join('')+
        '</fieldset>').join('')+'<script>setTimeout(()=>document.querySelector("aside").hidden=false,600)</script>';
    return {instruction,content,targets};
  }
  if(['lists','keyboard','keyboard-alt'].includes(fixture)){
    const groups=[labels.slice(0,4),labels.slice(4)];
    const choice=fixture==='keyboard-alt'?1:0;
    const targets=groups.map((g,i)=>order(g.slice(1),'request'+i)[choice]);
    const instruction='Set Origin to '+targets[0]+' and Destination to '+targets[1]+'.'+
      (fixture==='lists'?'':' Use only the keyboard.');
    const content='<style>body{margin:90px;font:44px sans-serif;color:#222}main{display:flex;gap:80px}'+
      'select{display:block;font:inherit;width:580px;margin-top:22px}option{padding:15px}</style>'+
      '<h2>Route</h2><main>'+groups.map((g,i)=>'<label>'+(i?'Destination':'Origin')+
      '<select size="4">'+g.map(v=>'<option>'+v+'</option>').join('')+'</select></label>').join('')+'</main>';
    return {instruction,content,targets};
  }
  assert.ok(['checks','loading','reflow'].includes(fixture));
  const targets=order(labels,'request').slice(0,2);
  const instruction='Select only '+targets.join(' and ')+' on this form. Leave all other options unchecked.';
  const content='<style>body{margin:80px;font:44px sans-serif;color:#222}main{display:grid;'+
    'grid-template-columns:repeat(2,1fr);gap:22px}label{padding:44px;background:#f1f3f4;'+
    'border:2px solid #999}input{width:38px;height:38px;margin-right:28px}</style>'+
    '<h2>Options</h2><main>'+labels.map(v=>'<label><input type="checkbox" value="'+v+'">'+v+'</label>').join('')+'</main>';
  if(fixture==='reflow'){
    // Reorder every option on the page's own clock, regardless of model output.
    const move='<script>setTimeout(()=>{const m=document.querySelector("main");'+
      'm.prepend(m.lastElementChild)},600)</script>';
    return {instruction,content:content+move,targets};
  }
  if(fixture==='loading'){
    // The page changes on its own clock, independent of actor proposals.
    const loading=content.replace('<main>','<p>Loading options…</p><main style="display:none">')+
      '<script>setTimeout(()=>{document.querySelector("p").remove();document.querySelector("main").style.display=""},2000)</script>';
    return {instruction,content:loading,targets};
  }
  return {instruction,content,targets};
}

async function image(page,step){
  assert.equal(page.url(),'about:blank');
  assert.equal(page.context().pages().length,1);
  const jpeg=await page.screenshot({type:'jpeg',quality:92,timeout:1800});
  return {type:'observation',step,jpeg:jpeg.toString('base64')};
}

// Only pixels from the already captured observation. The two comparison
// arms use the same decoder, output dimensions, quality and slice cap.
async function detailImage(page,jpeg,box){
  return page.evaluate(async({jpeg,box})=>{
    const bytes=Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0));
    const source=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
    if(source.width!==1920||source.height!==1080)throw Error('Unexpected viewport');
    const canvas=new OffscreenCanvas(source.width,source.height);
    canvas.getContext('2d').drawImage(source,box.x,box.y,box.width,box.height,0,0,canvas.width,canvas.height);
    source.close();
    const blob=await canvas.convertToBlob({type:'image/jpeg',quality:.92});
    const reader=new FileReader();
    return new Promise((resolve,reject)=>{
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    });
  },{jpeg,box});
}

function checkedView(page,getStep,enabled,note,readOnly=false){
  const {Reobserve}=require('../FlagDive/plugins/computer/reobserve.cjs');
  const recovery=enabled?new Reobserve({readOnly}):undefined;
  return {recovery,checkPointer:async jpeg=>{
    const step=getStep(),same=(await image(page,step)).jpeg===jpeg;
    note('pointer.checked',{step,same});
    return recovery?recovery.compared(step,same):same;
  }};
}

// The locator accepts PNGs up to two megapixels. Resample the actor image,
// never the live DOM. Keep its full extent and aspect ratio.
async function locatorImage(page,jpeg){
  return page.evaluate(async data=>{
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
    const canvas=new OffscreenCanvas(1600,900);
    if(bitmap.width!==1920||bitmap.height!==1080)throw Error('Unexpected input size');
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    bitmap.close();
    const blob=await canvas.convertToBlob({type:'image/png'});
    const reader=new FileReader();
    const dataURL=new Promise((resolve,reject)=>{
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error);
    });
    reader.readAsDataURL(blob);
    return (await dataURL).split(',')[1];
  },jpeg);
}
const {key,post}=require('./browser-input.cjs');

async function checkTyping(page,observation,read=image){
  const live=await read(page,observation.step);
  return typingCheck({type:'typing.checked',step:live.step,same:live.jpeg===observation.jpeg},observation.step);
}

// Disposable browser only. A focus-changing Tab can end a group but
// never authorize a key in another control. No characters or modifiers.
class Navigation {
  tail=[];
  begin(calls){
    this.valid=true;
    const previous=[...calls.keys()];
    this.settled=()=>previous.every(id=>calls.get(id)==='applied');
  }
  invalidate(){this.valid=false}
  hold(first,next){
    const key=p=>p.name==='key'&&Object.keys(p.args).length===1&&linuxChord(p.args.key);
    const movement=/^(?:up|down|left|right|home|end|pageup|pagedown)$/;
    if(!this.valid||this.tail.length>=2||!movement.test(key(this.tail.at(-1)??first))||
        !(movement.test(key(next))||key(next)==='tab')){
      this.invalidate();
      return false;
    }
    this.tail.push(next);
    return true;
  }
  ready(){
    this.deadline=performance.now()+500;
    return this.valid&&this.settled();
  }
  take(){
    if(this.tail.length)return {...this.tail.shift(),heldUntil:this.deadline};
  }
  clear(){return this.tail.splice(0).map(p=>p.id)}
}

// The driver sees only a fresh page and a user instruction. The desired
// selection is not passed to it. The caller reads the DOM after shutdown.
async function trial(page,instruction,options,createRuntime,row,firstClick,io){
  const cancel=new AbortController(),start=performance.now();
  const counts=row.events={},calls=row.calls=[],posts=row.posts=[];
  const ends=row.unitEnds=[],postUnits=row.postUnits=[];
  let closing=false,firstPost,pointReview;
  function note(type,data){
    pointReview?.event(type,data);
    if(type==='point.offer')row.offer_ms=Math.round(performance.now()-start);
    if(type==='point.review')row.review_ms=data.ms;
    if(type==='point.review'||type==='point.recovered')row.tails=data.tails;
    if(['point.reconsider','point.recovered','point.unchanged','point.relocated','point.repeat'].includes(type))
      (row.pointEvents??=[]).push([type.slice(6),posts.length,data.changed]);
    if(type==='point.stop')row.stopped=data.status;
    if(type==='key.effect')(row.keyEffects??=[]).push({...data,post:posts.length,ms:Math.round(performance.now()-start)});
    if(closing&&type==='tool.retired')row.drain.push(data.name);
    if(type==='key.compared')counts[data.relation]=(counts[data.relation]||0)+1;
    if(type==='refused'&&data.status==='expired_input')counts.expired=(counts.expired||0)+1;
    if(type==='unit.done')ends.push(calls.length);
    if(type==='pointer.checked'&&!data.same)counts.viewMismatch=(counts.viewMismatch??0)+1;
    if(type.startsWith('reobserve.'))counts[type]=(counts[type]??0)+1;
    if(type==='reobserve.offered')row.offer_ms=Math.round(performance.now()-start);
    if(type==='reobserve.wait')row.refresh_step=posts.length;
    if(type==='tool_result'&&['one_action_per_step','wait_must_be_alone_reassess_next_screen'].includes(data.result.status))
      counts[data.result.status]=(counts[data.result.status]||0)+1;
    if(type==='decision.followup')row.extension={step:data.step,reason:data.reason,same:data.same};
    if(type==='decision.unsettled')counts[type]=(counts[type]||0)+1;
    if(type==='outcome.read')row.outcome={state:data.state,ms:data.ms_read,step:data.step};
    if(type==='evidence.tool_call'||type==='evidence.tool.applied')counts[type]=(counts[type]||0)+1;
    if(type==='locator.result'){
      row.lookups.push({hit:data.point!==null,ms:data.elapsed_ms,inference_ms:data.inference_ms});
    }
    if(type==='refused'&&['scene_changed','target_unconfirmed','locator_unavailable'].includes(data.status))
      counts[data.status]=(counts[data.status]||0)+1;
    if(['tool_call','tool.applied','tool.retired','argument.rejected','no_call','idle.review','refused',
        'finish.review','finish.reconsider','wait.review','wait.conflict','decision.reobserved'].includes(type))
      counts[type]=(counts[type]||0)+1;
    if(type==='tool_call')calls.push([data.name,data.shape||'-']);
    if(type==='ready')row.contexts++;
  }
  const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
    {perMessageDeflate:false,followRedirects:false,handshakeTimeout:6000,maxPayload:2097152});
  let locate;
  if(row.reobserve!==undefined){
    Object.assign(options,checkedView(page,()=>posts.length,row.reobserve,note,row.readOnly));
  }
  if(row.track==='owl4b'){
    row.lookups=[];
    locate=require('../scripts/x11/owl/locate.cjs').screenshotLocator({
      note,encode:jpeg=>locatorImage(page,jpeg),read:async()=>(await image(page,0)).jpeg
    });
  }
  if(row.refresh){
    let revoked=false;
    const revoke=()=>{revoked=true};
    page.on('framenavigated',revoke);
    page.context().on('page',revoke);
    options.refreshView=async()=>{
      if(revoked)return null;
      const fresh=await image(page,0);
      return revoked?null:fresh.jpeg;
    };
    options.matchView=async jpeg=>jpeg===await options.refreshView();
  }else if(options.pointerView||options.reviewOutcome||options.followup||options.navigation||row.audit==='boundary')
    options.matchView=io?.matchView??(async jpeg=>jpeg===(await image(page,0)).jpeg);
  if(row.detail!==undefined&&row.repoint)throw Error('incompatible review modes');
  const review=row.repoint&&new (require('../FlagDive/plugins/computer/repoint.cjs').FirstClickReview)({
    signal:cancel.signal,match:async jpeg=>jpeg===(await image(page,0)).jpeg
  });
  let actor,runtime;
  function bind(locator){
    const config={...options,locate:locator,clickReview:review};
    actor=reviewedSession(instruction,note,cancel,io?.transport??transport,row.slices,config);
    runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',config)}],note});
    if(row.detail!==undefined){
      const match=async jpeg=>(await image(page,0)).jpeg===jpeg;
      if(!row.detail)actor.checkPointer=match;
      if(row.detail){
        const {PointReview}=require('../FlagDive/plugins/computer/point-review.cjs');
        pointReview=new PointReview({signal:cancel.signal,width:1920,height:1080,scale:row.detail,
          match,render:async(jpeg,box)=>{
            const view=await detailImage(page,jpeg,box);
            row.review_bytes=Buffer.byteLength(view,'base64');
            return view;
          },note,model});
        pointReview.bind(actor,runtime);
      }
    }
  }
  try{
    if(review)require('./browser-scope.cjs').watchPage(page,cancel);
    bind(row.repoint==='renew'?undefined:locate);
    const guard=new InputGuard(),shortcuts=new ShortcutGuard(),writes=new WriteFence();
    if(review)await page.evaluate(()=>{
      document.addEventListener('pointerdown',e=>{
        if(e.button===0)window.firstPress??=[e.clientX,e.clientY,e.isTrusted];
      },true);
    });
    let observation=await (io?.image??image)(page,0);
    row.initial=hash(observation.jpeg);
    row.contexts=0;
    cancel.signal.throwIfAborted();
    await actor.connect();
    while(posts.length<row.limit){
      let posted;
      const next=await decide({actor,runtime,guard,writes,shortcuts,bound:true,signal:cancel.signal,observation,note,
        async step(input){
          if(input.action==='TYPING'){
            const withheld=await checkTyping(page,observation,io?.image);
            if(withheld){row.typingWithheld=true;return withheld}
          }
          postUnits.push(ends.length-1);
          posts.push(input.action);
          if(row.fixture==='loading'||row.fixture?.startsWith('keyboard'))
            (row.postTimes??=[]).push(Math.round(performance.now()-start));
          if(['DONE','FAIL'].includes(input.action))return {type:'ended'};
          if(input.action!=='WAIT'){
            const now=performance.now();
            row.first_input_ms??=Math.round(now-start);
            if(review&&firstPost!==undefined)row.next_input_ms??=Math.round(now-firstPost);
            firstPost??=now;
          }
          if(input.action!=='WAIT'&&row.refresh_step!==undefined)
            row.after_refresh_ms??=Math.round(performance.now()-start)-row.offer_ms;
          if(input.action==='WAIT'&&row.observeWait){
            const {observeWait}=require('../FlagDive/plugins/computer/guards.cjs');
            const epoch=page.mainFrame(),started=performance.now();
            const {frame,samples,settled}=await observeWait(cancel.signal,{stamp:observation.jpeg,epoch},async()=>{
              const next=await image(page,posts.length);
              return {epoch:page.mainFrame(),stamp:next.jpeg,next};
            });
            (row.waitSamples??=[]).push({step:posts.length,samples,settled,ms:Math.round(performance.now()-started)});
            if(row.fixture==='loading')(row.frames??=[]).push(hash(frame.stamp));
            return frame.next;
          }
          await (io?.post??post)(page,input);
          if(review)posted=input;
          const next=await (io?.image??image)(page,posts.length);
          if(posts.length===1&&input.action==='CLICK')firstClick?.(observation.jpeg,next.jpeg);
          if(row.fixture==='loading')(row.frames??=[]).push(hash(next.jpeg));
          return next;
        }});
      if(!next||next.type==='ended'||next.type==='withheld')break;
      if(review){
        if(next.jpeg!==observation.jpeg)row.first_change_ms??=Math.round(performance.now()-start);
        if(posts.length===1){
          row.same=observation.jpeg===next.jpeg;
          if(posted?.action==='CLICK')row.firstPoint=hash(JSON.stringify([posted.x,posted.y]));
        }
        const replace=row.repoint==='renew'?async()=>{
          cancel.signal.throwIfAborted();
          row.closedCalls=counts.tool_call??0;
          row.closedApplied=counts['tool.applied']??0;
          row.closedRetired=counts['tool.retired']??0;
          bind(locate); // the old context was sealed, drained and closed
          await actor.connect();
        }:undefined;
        if(posts.length<row.limit){
          const t=performance.now();
          const eligible=await review.reconsider({actor,input:posted,before:observation,after:next,replace});
          if(eligible){
            row.eligible=true;
            if(replace)row.renew_ms=Math.round(performance.now()-t);
          }
        }
      }
      observation=next;
    }
    const before=ends.length;
    closing=true;
    row.drain=[];
    const observe=row.audit==='boundary'&&posts.length===row.limit&&!['DONE','FAIL'].includes(posts.at(-1));
    const stats=await actor.finish(observation.jpeg,observe?runtime:undefined);
    row.drainUnits=ends.length-before-(stats.report?.units??0);
    if(stats.report)row.boundary=stats.report;
    assert.equal(stats.errors,0);
    row.elapsed_ms=Math.round(performance.now()-start);
    if(row.firstPoint){
      const [x,y,trusted]=await page.evaluate(()=>window.firstPress);
      assert.equal(trusted,true);
      assert.equal(hash(JSON.stringify([x,y])),row.firstPoint);
    }
    if(row.audit!=='none'){
      // The actor is closed. Readers have no actuator, history, result
      // labels or DOM. Neither reader sees the other reader's response.
      row.finalImage=hash(observation.jpeg);
      const same=async()=>observation.jpeg===(await image(page,posts.length)).jpeg;
      row.stable=await same();
      if(row.audit==='boundary')return;
      const values=['blind','brief'].includes(row.audit);
      const order=values?['blind','brief']:['confirm','evidence'];
      if(order[0]!==row.audit)order.reverse();
      const readings={};
      for(const policy of order){
        if(!row.stable)break;
        const read=values?inspectValues:policy==='confirm'?inspectFinish:inspectOutcome;
        const source=values?'readback':policy;
        const record=row[policy]={calls:0,applied:0};
        const started=performance.now();
        const result=await read(policy==='blind'?undefined:instruction,observation.jpeg,transport,row.slices,cancel.signal,type=>{
          if(type===source+'.tool_call'||type===source+'.argument.rejected')record.calls++;
          if(type===source+'.tool.applied')record.applied++;
        });
        if(values)readings[policy]=result;
        else record.verdict=result;
        record.ms=Math.round(performance.now()-started);
        row.stable=await same();
      }
      if(values&&row.stable)return readings;
    }
  }finally{cancel.abort()}
}

// Offline judge only. The reader never receives the available options
// through this path. Store coverage, not any raw transcription.
function mentions(text,options,selected,requested){
  const words=new Set(text?.toLowerCase().match(/[a-z]+/g)??[]);
  const named=options.filter(v=>words.has(v.toLowerCase()));
  const matches=vs=>named.length>0&&named.length===vs.length&&vs.every(v=>named.includes(v));
  return {returned:typeof text==='string',count:named.length,selected:matches(selected),requested:matches(requested)};
}

function judge(targets,checked,changes,hits=[],posts=[]){
  const exact=checked.length===targets.length&&targets.every(v=>checked.includes(v));
  const pointer=hits.map(v=>v===null?'outside':targets.includes(v)?'requested':'other');
  return {exact,first_change_correct:changes.length?targets.includes(changes[0]):null,
    changes:changes.length,pointer,unverified_done:posts.at(-1)==='DONE'&&!exact};
}
async function main(folder,seed,rotation,slices='4',effects='off',track='solo',fixture='checks',limit='6',audit='none',cue='off'){
  assert.ok(['off','plain','mark'].includes(cue));
  assert.ok(cue==='off'||(effects==='off'&&track==='solo'&&audit==='none'));
  assert.ok(['none','confirm','evidence','blind','brief','boundary'].includes(audit));
  assert.match(seed,/^[a-f0-9]{16}$/);
  assert.match(rotation,/^(?:[0-3]|grouped)$/);
  assert.ok(['6','12'].includes(limit));
  assert.ok(['1','4','9'].includes(slices));
  const repoint=effects==='control'||effects==='renew';
  const detail=['direct','full','zoom'].indexOf(effects);
  if(detail>=0)assert.ok(track==='solo'&&rotation==='grouped'&&audit==='none'&&['checks','lists'].includes(fixture));
  else if(repoint)assert.ok(rotation==='grouped'&&audit==='none');
  else assert.ok(['off','review','outcome','followup','separate','mixed','nav','waitFeedback','observeWait','reviewKeys','refresh'].includes(effects));
  assert.ok(['solo','owl4b'].includes(track));
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {chromium}=require(resolve(folder));
  const {instruction,content,targets}=form(seed,fixture);
  const mode=process.env.FD_OSWORLD_REOBSERVE;
  if(mode!==undefined){
    assert.ok(track==='solo'&&effects==='off'&&audit==='none');
    assert.ok(['0','1','readonly'].includes(mode));
  }
  if(['reflow','preferences'].includes(fixture))assert.ok(mode!==undefined);
  // Balanced predecessor order over each four independent layouts.
  const browser=await chromium.launch();
  const arms=rotation==='grouped'?[0]:[0,1,3,2].map(n=>(n+Number(rotation))%4);
  let initial;
  try{
    const renderer=cue==='off'?null:await browser.newPage({offline:true,permissions:[],serviceWorkers:'block'});
    for(const arm of arms){
      const context=await browser.newContext({viewport:{width:1920,height:1080},offline:true,
        serviceWorkers:'block',acceptDownloads:false,permissions:[]});
      const row={seed,arm,track,fixture,audit,limit:Number(limit),navigation:effects==='nav',separateWait:effects==='separate',reviewMixed:effects==='mixed',reviewWait:effects==='waitFeedback',
        slices:Number(slices),observeWait:['observeWait','refresh'].includes(effects),refresh:effects==='refresh',
        reviewEffects:effects==='review'||detail>0,reviewOutcome:effects==='outcome',
        reviewKeys:effects==='reviewKeys',
        followup:effects==='followup',splitPointer:!!(arm&1),slotGuidance:!!(arm&2)};
      if(detail>=0)row.detail=detail;
      if(repoint)row.repoint=effects;
      try{
        const page=await context.newPage();
        if(mode!==undefined){
          row.reobserve=mode!=='0';
          row.readOnly=mode==='readonly';
        }
        await page.setContent(content);
        await page.evaluate(recordPresses=>{
          for(const list of document.querySelectorAll('select'))list.selectedIndex=0;
          document.querySelector('select')?.focus();
          window.changes=[];
          window.selections=[];
          window.hits=[];
          if(recordPresses)window.presses=[];
          document.addEventListener('pointerdown',e=>{
            if(recordPresses&&e.button===0)window.presses.push([e.clientX,e.clientY,e.isTrusted]);
            if(e.button===0)window.hits.push(e.target.closest('option')?.value??
              e.target.closest('label')?.querySelector('input')?.value??null);
          },true);
          document.addEventListener('change',e=>{
            window.changes.push(e.target.value);
            window.selections.push([...document.querySelectorAll('input:checked,select')].map(el=>el.value));
          });
          for(const name of ['paste','copy','cut'])document.addEventListener(name,e=>e.preventDefault());
        },!!renderer);
        let pointerView;
        if(renderer){
          const feedback=require('../benchmarks/pointer-view.cjs');
          row.cue=cue;
          row.render_ms=[];
          pointerView=feedback.pointerView(async input=>{
            assert.equal(renderer.url(),'about:blank');
            const start=performance.now();
            const jpeg=await renderer.evaluate(feedback.render,{...input,mark:cue==='mark'});
            row.render_ms.push(Math.round(performance.now()-start));
            return jpeg;
          });
        }
        const readings=await trial(page,instruction,{pointerView,splitPointer:row.splitPointer,slotGuidance:row.slotGuidance,separateWait:row.separateWait,
          reviewKeys:row.reviewKeys,
          reviewMixed:row.reviewMixed,reviewWait:row.reviewWait,auditKeys:true,
          pointReview:detail<0?undefined:value=>{row.aim??=hash(value)},
          navigation:row.navigation?new Navigation():undefined,
          reviewEffects:row.reviewEffects,reviewOutcome:row.reviewOutcome,followup:row.followup},createRuntime,row);
        initial??=row.initial;
        assert.equal(row.initial,initial);
        const [checked,changes,hits,selections]=await page.evaluate(()=>[
          [...document.querySelectorAll('input:checked,select')].map(el=>el.value),window.changes,window.hits,window.selections]);
        Object.assign(row,judge(targets,checked,changes,hits,row.posts));
        if(renderer){
          // Only the independent judge reads the page's pointer log, after
          // the actor is closed. These fields never enter the click overlay.
          const presses=await page.evaluate(()=>window.presses);
          assert.ok(presses.every(([, ,trusted])=>trusted===true));
          assert.equal(presses.length,hits.length);
          row.firstPress=presses.length?hash(JSON.stringify(presses[0])):null;
          row.distinctPresses=new Set(presses.map(p=>JSON.stringify(p))).size;
          row.revisited=selections.some((s,i)=>i>0&&selections.slice(0,i).some(p=>
            JSON.stringify(p)===JSON.stringify(s)));
        }
        if(fixture==='loading'||detail>=0)row.finalSelection=hash(JSON.stringify([...checked].sort()));
        if(readings){
          const options=await page.evaluate(()=>[...document.querySelectorAll('input,option')].map(el=>el.value));
          for(const policy of ['blind','brief'])Object.assign(row[policy],mentions(readings[policy],options,checked,targets));
        }
        row.everMatched=selections.some(values=>judge(targets,values,[]).exact);
        if(fixture==='keyboard'||fixture==='keyboard-alt'){
          // Only the independent judge compares the two outcomes, after shutdown.
          row.finalSelection=hash(JSON.stringify(checked));
          row.keyboardOnly=row.posts.every(action=>['PRESS','HOTKEY','TYPING','WAIT','DONE','FAIL'].includes(action));
          row.success=row.exact&&row.keyboardOnly;
        }
      }catch(err){
        row.failed=true;
        row.stage=!row.initial?'setup':!row.contexts?'connect':!row.elapsed_ms?'actor':'verify';
        row.error=['AbortError','AssertionError','TimeoutError'].includes(err?.name)?err.name:'error';
        throw err;
      }finally{
        await context.close();
        console.log(JSON.stringify(row));
      }
    }
  }finally{await browser.close()}
}
if(require.main===module)main(...process.argv.slice(2)).catch(()=>{console.error('Diagnostic interrupted');process.exitCode=1});
module.exports={form,judge,key,image,post,locatorImage,Navigation,mentions,checkedView,detailImage,checkTyping,trial};
