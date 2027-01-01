#!/usr/bin/env node
'use strict';
// Run the regular actor to completion. In new sessions, observe its first
// post-click screenshot without the instruction or a path to the actuator.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {resolve}=require('node:path');
const {WebSocket}=require('ws');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {changedRegion}=require('../FlagDive/plugins/computer/change-view.cjs');
const {inspectValues,inspectSelection}=require('../benchmarks/verified.cjs');
const {trial,form,judge,mentions}=require('./browser-options.cjs');
const hash=data=>createHash('sha256').update(data).digest('hex');

async function views(renderer,before,after){
  assert.equal(renderer.url(),'about:blank');
  const frames=await renderer.evaluateHandle(async images=>{
    const decode=async jpeg=>{
      const bytes=Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0));
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
      const {width,height}=bitmap;
      try{
        if(width*height>8388608)throw Error('oversize frame');
        const canvas=new OffscreenCanvas(width,height);
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(bitmap,0,0);
        return {canvas,width,height,pixels:ctx.getImageData(0,0,width,height).data};
      }finally{bitmap.close()}
    };
    const a=await decode(images[0]),b=await decode(images[1]);
    if(a.width!==b.width||a.height!==b.height)throw Error('surface size changed');
    return {a:a.pixels,b:b.pixels,canvas:b.canvas,width:b.width,height:b.height};
  },[before,after]);
  try{
    const region=await frames.evaluate(changedRegion);
    if(!region)return null;
    // Both views come from the same decoded post image. Keep native
    // resolution, JPEG quality and the maximum slice count identical.
    return await frames.evaluate(async({canvas,width,height},region)=>{
      async function encode(source){
        const blob=await source.convertToBlob({type:'image/jpeg',quality:.92});
        const reader=new FileReader();
        return new Promise((resolve,reject)=>{
          reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.onerror=()=>reject(reader.error);
          reader.readAsDataURL(blob);
        });
      }
      const {x,y,width:w,height:h}=region;
      const crop=new OffscreenCanvas(w,h);
      crop.getContext('2d').drawImage(canvas,x,y,w,h,0,0,w,h);
      return {full:await encode(canvas),crop:await encode(crop),area:w*h/(width*height)};
    },region);
  }finally{await frames.dispose()}
}

async function read(jpeg,record,structured){
  const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
    {perMessageDeflate:false,followRedirects:false,handshakeTimeout:6000,maxPayload:2097152});
  const start=performance.now();
  record.calls=record.applied=0;
  try{
    const source=structured?'selection':'readback';
    const note=type=>{
      if(type===source+'.tool_call'||type===source+'.argument.rejected')record.calls++;
      if(type===source+'.tool.applied')record.applied++;
    };
    const signal=AbortSignal.timeout(8000);
    return await (structured?inspectSelection(jpeg,transport,4,signal,note):
      inspectValues(undefined,jpeg,transport,4,signal,note));
  }finally{record.ms=Math.round(performance.now()-start)}
}

// Runs only after every model connection is closed. The named change
// is measured separately from recognition of the entire selected set.
function score(text,labels,first){
  const {returned,count,selected}=mentions(text,labels,first?.values??[],[]);
  const words=new Set(text?.toLowerCase().match(/[a-z]+/g)??[]);
  const named=labels.filter(v=>words.has(v.toLowerCase()));
  const contains=first?named.includes(first.value):null;
  return {returned,count,contains,clean:contains===null?null:
    contains&&named.every(v=>first.values.includes(v)),all:first?selected:null};
}

function selectedScore(labels,first){
  const returned=Array.isArray(labels),count=labels?.length??0;
  const contains=first?returned&&labels.includes(first.value):null;
  const clean=contains&&labels.every(v=>first.values.includes(v));
  return {returned,count,contains,clean,all:clean&&count===first.values.length};
}

async function main(folder,seed,fixture,order,compare='off'){
  assert.match(seed,/^[a-f0-9]{16}$/);
  assert.ok(['checks','lists'].includes(fixture)&&['full','crop'].includes(order));
  assert.ok(['off','text','array'].includes(compare));
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await require(resolve(folder)).chromium.launch();
  const row={fixture,seed,order,limit:6,track:'solo',audit:'none',slices:4};
  if(compare!=='off')row.compare=compare;
  const isolated={viewport:{width:1920,height:1080},offline:true,serviceWorkers:'block',
    acceptDownloads:false,permissions:[]};
  try{
    const {instruction,content,targets}=form(seed,fixture);
    const page=await browser.newPage(isolated);
    await page.setContent(content);
    await page.evaluate(()=>{
      for(const list of document.querySelectorAll('select'))list.selectedIndex=0;
      document.querySelector('select')?.focus();
      const values=()=>[...document.querySelectorAll('input:checked,select')].map(el=>el.value);
      const events=window.events={hits:[],changes:[],initial:values()};
      let presses=0,keys=0;
      document.addEventListener('keydown',()=>keys++,true);
      document.addEventListener('pointerdown',e=>{
        presses++;
        if(e.button===0)events.hits.push(e.target.closest('option')?.value??
          e.target.closest('label')?.querySelector('input')?.value??null);
      },true);
      document.addEventListener('change',e=>events.changes.push({
        presses,keys,trusted:e.isTrusted,value:e.target.value,values:values()
      }));
      for(const name of ['paste','copy','cut'])document.addEventListener(name,e=>e.preventDefault());
    });
    let pair;
    await trial(page,instruction,{auditKeys:true},createRuntime,row,
      (before,after)=>{pair={before,after}});
    const readings={};
    if(pair){
      assert.equal(hash(pair.before),row.initial);
      row.after=hash(pair.after);
      const renderer=await browser.newPage(isolated);
      const t=performance.now();
      const images=await views(renderer,pair.before,pair.after);
      row.render_ms=Math.round(performance.now()-t);
      await renderer.close();
      if(images){
        row.area=images.area;
        const orderOfViews=order==='full'?['full','crop']:['crop','full'];
        const policies=compare==='off'?['text']:[compare,compare==='array'?'text':'array'];
        for(const policy of policies)for(const view of orderOfViews){
          const structured=policy==='array';
          const name=structured?view+'Array':view;
          const record=row[name]={};
          try{
            readings[name]=await read(images[view],record,structured);
          }catch{
            record.failed=true;
            readings[name]=undefined;
          }
        }
      }
    }
    const {hits,changes,initial,labels,final}=await page.evaluate(()=>({
      ...window.events,labels:[...document.querySelectorAll('input,option')].map(el=>el.value),
      final:[...document.querySelectorAll('input:checked,select')].map(el=>el.value)
    }));
    Object.assign(row,judge(targets,final,changes.map(c=>c.value),hits,row.posts));
    const first=pair&&changes.find(c=>c.presses===1&&c.keys===0);
    if(first){
      assert.ok(first.trusted&&first.values.includes(first.value));
      assert.ok(!initial.includes(first.value));
      row.pressAgrees=first.value===hits[0];
    }
    row.firstChange=!!first;
    row.changeRequested=first?targets.includes(first.value):null;
    row.retained=first?final.includes(first.value):null;
    row.everMatched=changes.some(c=>judge(targets,c.values,[]).exact);
    for(const [name,value] of Object.entries(readings))
      Object.assign(row[name],name.endsWith('Array')?selectedScore(value,first):score(value,labels,first));
  }catch(err){
    row.failed=true;
    row.stage=!row.initial?'setup':!row.elapsed_ms?'actor':'audit';
    throw err;
  }finally{
    console.log(JSON.stringify(row));
    await browser.close();
  }
}
if(require.main===module)main(...process.argv.slice(2)).catch(e=>{
  console.error(e.name);process.exitCode=1;
});
module.exports={views,score,selectedScore,read};
