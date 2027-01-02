'use strict';
const {execFile}=require('node:child_process');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {Receipts}=require('../../solo/receipts.cjs');
const {Generations}=require('../../solo/turns.cjs');
const {TaskState}=require('../../solo/task-state.cjs');

function nativeAX(root,request,signal){
  return new Promise((resolve,reject)=>{
    const binary=path.resolve(__dirname,'../../../.build/Accessibility');
    const child=execFile(binary,[root],{signal,timeout:4500,maxBuffer:256*1024},(error,out)=>{
      let row;
      try{row=JSON.parse(out)}catch{return reject(Error('Accessibility helper unavailable'))}
      if(error||!row.ok)return reject(Error('AX '+(row.error||'unavailable')));
      resolve(row);
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(request));
  });
}

// The host grants named, local fixtures only. The model cannot request a path,
// a bundle ID, a process ID, a shortcut, or a click outside the observed tree.
async function createComputer({root,targets,note=()=>{},invoke=nativeAX,planner,profile,guard=()=>{}}){
  const {createRuntime}=await import('../../pi/runtime.mjs');
  const grants=new Map(Object.entries(structuredClone(targets)));
  if(!path.isAbsolute(root)||!grants.size)throw Error('Missing workspace');
  for(const [name,target] of grants){
    if(!/^[a-z][a-z0-9_-]{0,35}$/.test(name)||!path.isAbsolute(target.path)||
       !path.resolve(target.path).startsWith(path.resolve(root)+path.sep))throw Error('Invalid target');
  }
  const names=[...grants.keys()];
  const args={target:{type:'string',enum:names},id:{type:'string'},text:{type:'string'},find:{type:'string'},
    prefix:{type:'string',description:'仅重名时可选，原文紧邻的前文'},
    suffix:{type:'string',description:'仅重名时可选，原文紧邻的后文'}};
  const tools=[];
  function add(name,description,keys,optional=[]){
    tools.push({name,description,parameters:{type:'object',additionalProperties:false,
      properties:Object.fromEntries([...keys,...optional].map(k=>[k,args[k]])),required:keys}});
  }
  add('focus','切换到获准的目标窗口并观察控件。',['target']);
  add('observe','读取指定窗口可见的控件和文本。',['target']);
  if([...grants.values()].some(g=>g.openText))
    add('open_text','用文本编辑打开访达中刚看到的文本文件并读取正文。',['target','id']);
  add('readback','再次读取目标，核验操作结果。',['target']);
  if([...grants.values()].some(g=>g.click))add('click','点击上次观察中可操作的控件。',['target','id']);
  if([...grants.values()].some(g=>g.write))add('type','将指定可编辑文本框的内容替换为新文字。',['target','id','text']);
  if([...grants.values()].some(g=>g.replace))add('replace','仅替换目标文本框里唯一的一处文字。find 是原文片段，text 是替换后的新片段。不要重写全文。',['target','id','find','text'],['prefix','suffix']);
  if(planner&&!planner.stallOnly)tools.push(structuredClone(planner.declaration));
  const runtime=createRuntime({plugins:[{id:'computer',label:'Computer',tools:()=>profile?.tools??tools},...(profile?.plugins??[])],note});
  const turns=new Generations(),seen=new Map(),ids=new Set();
  // Keep a short-lived identity pin, never a second set of actionable IDs.
  const pins=new Map();
  let active,front,sourcePin,uncertain=false;
  async function call(action,target,extra,signal){
    const {app,path:file}=grants.get(target);
    signal.throwIfAborted();
    guard();
    const row=await invoke(root,{app,path:file,action,...extra},signal);
    signal.throwIfAborted();
    if(!row.ok||row.app!==app||row.path!==file||!row.pid||!row.window||!Array.isArray(row.elements)||
       (extra.pid&&(row.pid!==extra.pid||row.window!==extra.window)))throw Error('AX target changed');
    return row;
  }
  function remember(target,row){
    const snapshot={pid:row.pid,window:row.window,elements:structuredClone(row.elements)};
    seen.set(target,snapshot);
    if(row.front)front={target,...snapshot};
    const grant=grants.get(target);
    if(planner?.advise&&row.front&&!grant.write&&!grant.replace){
      pins.delete(target);
      pins.set(target,{pid:row.pid,window:row.window,text:visible(row)});
      if(pins.size>3)pins.delete(pins.keys().next().value);
    }
    // Omit native identifiers and host paths from the model-facing receipt.
    return {target,front:row.front,elements:row.elements,text:row.text};
  }
  function visible(row){
    return row.elements.filter(e=>e.editable||e.pressable||e.text).slice(0,16)
      .filter(e=>e.text&&!e.editable).map(e=>e.text).join('\n').slice(0,480);
  }
  async function recheckReads(generation,targets,signal){
    turns.guard(generation);
    if(uncertain||active)throw Error('Unsettled action');
    const views=[];
    const current=AbortSignal.any([signal,turns.current.signal]);
    for(const [target,{pid,window,text}] of pins){
      if(!text||!targets.includes(target))continue;
      let row;
      try{row=await call('observe',target,{pid,window},current)}
      catch(error){if(error.message==='AX hidden')continue;throw error}
      current.throwIfAborted();
      if(visible(row)!==text)throw Error('Source changed');
      views.push({target,text});
    }
    return views;
  }
  async function checkSource(generation){
    turns.guard(generation);
    const {text,...identity}=sourcePin;
    guard();
    const pin=await invoke(root,{...identity,action:'readback'},turns.current.signal);
    turns.guard(generation);
    if(!pin.ok||Object.keys(identity).some(k=>identity[k]!==pin[k])||pin.text!==text||
      (front.target==='source'&&!pin.front))throw Error('Source changed');
  }
  async function checkFront(generation,restore){
    turns.guard(generation);
    if(!front||uncertain)throw Error('No verified foreground');
    if(sourcePin){
      try{await checkSource(generation)}
      catch(e){
        // Stage Manager shrinks an inactive app to thumbnails. Only a focus
        // back to a pinned sibling can restore it. Never waive the check for
        // an edit, a foreground source, or a different app.
        if(e.message!=='AX hidden'||front.target==='source'||!restore||
          restore.grant.app!==sourcePin.app||restore.grant.pin?.pid!==sourcePin.pid||
          !restore.grant.pin.number||restore.grant.path===sourcePin.path||
          grants.get(front.target)?.app===sourcePin.app)throw e;
        turns.guard(generation);
        restore.pending=true;
        note('source.deferred',{});
      }
      if(front.target==='source')return front.target;
    }
    const {target,pid,window,elements}=front;
    const row=await call('observe',target,{pid,window},turns.current.signal);
    turns.guard(generation);
    const state=rows=>rows.filter(r=>r.text||r.editable||r.selected).map(r=>[r.id,r.text,r.selected]);
    if(!row.front||JSON.stringify(state(row.elements))!==JSON.stringify(state(elements)))
      throw Error('Foreground changed');
    return target;
  }
  async function apply(name,data,signal){
    if(name==='request_plan'){
      if(!planner||uncertain||(planner.available?!planner.available(data.reason):planner.requests)||Object.keys(data).length!==1||
        !['complex','blocked'].includes(data.reason))throw Error('Planning unavailable');
      return {reason:data.reason};
    }
    const {target,id,text,find,prefix,suffix}=data,grant=grants.get(target);
    if(!grant)throw Error('Target unavailable');
    // Private completion of a checked write, never a model-facing tool.
    if(name==='save'){
      const pin=grant.pin;
      if(!grant.save||!grant.write||!pin?.pid||!pin.number||!text||grant.initial!==text||
         grant.app!=='com.apple.TextEdit'||uncertain||await checkFront(turns.id)!==target)
        throw Error('Save not authorized');
      signal.throwIfAborted();
      uncertain=true;
      const saved=await call('save',target,{pid:pin.pid,window:String(pin.number),text},signal);
      if(!saved.saved||!saved.front||saved.text!==text||typeof saved.pressed!=='boolean')
        throw Error('Save not confirmed');
      uncertain=false;
      return {pressed:saved.pressed};
    }
    if(name==='focus'||name==='observe'||name==='readback'){
      const restore={grant,pending:false};
      const generation=turns.id;
      if(name==='focus'){
        // Detect external foreground changes before moving focus ourselves.
        if(front)await checkFront(generation,restore);
        seen.clear();
      }
      let row=await call(name,target,{},signal);
      if(restore.pending){
        if(!row.front||row.pid!==grant.pin.pid||row.window!==String(grant.pin.number))throw Error('Focus failed');
        await checkSource(generation);
        row=await call('readback',target,{pid:row.pid,window:row.window},signal);
        note('source.revalidated',{});
      }
      if(name==='focus'&&!row.front)throw Error('Focus failed');
      if((grant.write||grant.replace)&&typeof grant.initial==='string'&&row.text!==grant.initial){
        seen.clear();front=undefined;
        throw Error('Destination changed');
      }
      return remember(target,row);
    }
    if(uncertain)throw Error('Takeover required after an unverified change');
    const prior=seen.get(target),node=prior?.elements.find(e=>e.id===id);
    if(name==='open_text'){
      if(sourcePin||!node||node.role!=='AXRow'||grant.app!=='com.apple.finder'||!grant.openText?.includes(node.text))
        throw Error('File unavailable or not permitted');
      if(await checkFront(turns.id)!==target)throw Error('Foreground changed');
      const {openText}=require('./text-source.cjs');
      const result=await openText({base:grant.path,root,filename:node.text,signal,invoke,guard});
      signal.throwIfAborted();
      const {pin,...view}=result;
      sourcePin=pin;
      seen.clear();front={target:'source'};
      return view;
    }
    let expected;
    if(name==='replace'){
      if(!grant.replace||!node?.replaceable||!node.editable||!find||find===text||find===node.text||
        [find,text,prefix,suffix].some(v=>v!==undefined&&(!v.isWellFormed()||v.length>256||v.includes('\0'))))
        throw Error('Replacement unavailable');
      const needle=(prefix??'')+find+(suffix??'');
      const at=node.text.indexOf(needle);
      if(at<0||at!==node.text.lastIndexOf(needle))throw Error('Expected a unique text match');
      const start=at+(prefix?.length??0);
      expected=node.text.slice(0,start)+text+node.text.slice(start+find.length);
      if(expected.length>4096)throw Error('Replacement exceeds document limit');
    }else if(name==='type'&&grant.write&&node?.editable&&text.length<=4096)expected=text;
    else if(name!=='click'||!grant.click||!node?.pressable)
      throw Error('Element unavailable or not permitted');
    if(sourcePin&&await checkFront(turns.id)!==target)throw Error('Foreground changed');
    const {pid,window}=prior;
    const generation=turns.id;
    let mark,confirmed;
    const driver={app:grant.app,windowId:window,mark:()=>mark,check:async()=>{
      const row=await call('observe',target,{pid,window},signal);
      if(!row.front||!row.elements.some(e=>e.id===id&&e.role===node.role&&e.text===node.text))
        throw Error('Focus or element changed');
      mark={id:randomUUID(),captured:performance.now(),app:grant.app,source:'AX'};
      return {window_id:window};
    }};
    const task=active=new TaskState({turns,plan:[{kind:name,target,id}]});
    const queue=new Receipts({driver,note,guard:()=>signal.throwIfAborted()});
    queue.generation=generation;
    seen.clear();
    try{
      await task.run({generation,index:0,queue,execute:async()=>{
        uncertain=true;
        await call(name,target,{pid,window,id,text,find,prefix,suffix},signal);
      },verify:async()=>{
        confirmed=await call('readback',target,{pid,window},signal);
        if(!confirmed.front)return false;
        return expected!==undefined?confirmed.text===expected:
          confirmed.elements.some(e=>e.id===id&&(e.focused||e.selected));
      }});
      uncertain=false;
      if(expected!==undefined&&typeof grant.initial==='string')grant.initial=confirmed.text;
      return remember(target,confirmed);
    }finally{active=null}
  }
  return {
    declarations:runtime.declarations,checkFront,recheckReads,
    get sourceObservation(){return sourcePin?.text},
    retire(generation){
      turns.guard(generation);
      if(uncertain||active)throw Error('Unsettled action');
      seen.clear();turns.next('replan');
    },
    takeover(){pins.clear();sourcePin=undefined;front=undefined;seen.clear();if(active)active.takeover();else turns.next('takeover')},
    get generation(){return turns.id},
    get signal(){return turns.current.signal},
    dispatch({id,name,args,model,generation}){
      turns.guard(generation);
      if(!id||ids.has(id))throw Error('Duplicate operation');
      ids.add(id);
      const signal=turns.current.signal;
      const perform=(op,data)=>apply(op,data,signal);
      return runtime.dispatch({id,name,args,model,signal,execute:v=>
        profile?profile.execute({id,name,data:v,signal,perform}):perform(name,v)});
    }
  };
}
module.exports={createComputer};
