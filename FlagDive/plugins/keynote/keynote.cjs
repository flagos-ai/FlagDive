'use strict';
const {execFile}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const {setTimeout:delay}=require('node:timers/promises');
const build=path.resolve(__dirname,'../../../.build');
const binary=path.join(build,'SurfaceRTC');
const script=path.join(__dirname,'Keynote.applescript');

function invoke(program,args,input,signal,timeout=15000){
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const child=execFile(program,args,{timeout,signal,maxBuffer:6*1024*1024},(err,out,stderr)=>{
      if(err?.killed&&!signal.aborted&&args.at(-1)==='--snapshot')
        return reject(Object.assign(Error('Snapshot timed out'),{code:'SNAPSHOT_TIMEOUT'}));
      if(err)return reject(Error((stderr||out||err.message).trim().slice(0,600)));
      try{resolve(JSON.parse(out))}catch{reject(Error('Invalid application reply'))}
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(input===undefined?'':JSON.stringify(input));
  });
}
class Keynote {
  constructor(dir,note,signal){
    this.file=path.join(dir,'Deck.key');
    this.output=path.join(dir,'Deck.pptx');
    Object.assign(this,{app:"Keynote",binary,note,signal});
  }
  async send(verb,...args){
    this.signal.throwIfAborted();
    const result=await invoke(path.join(build,'ApplicationCommand'),[script],
      [verb,this.file,this.docId||'',...args.map(String)],this.signal,verb==='prepare'?90000:15000);
    this.note('keynote.reply',{verb,result});
    return result;
  }
  async prepare(fullscreen=false){
    if(fs.existsSync(this.file)||fs.existsSync(this.output))throw Error('Output exists');
    const [docId,...layouts]=await this.send('prepare',this.waves?'waves':'white');
    if(!docId||!layouts.length)throw Error('Missing Keynote document');
    this.docId=docId;
    const start=performance.now();
    // Never replay an AX write after a missing or ambiguous acknowledgement.
    if(fullscreen)await this.expand();
    const deadline=performance.now()+6000;
    let previous,pid,probes=0;
    while(performance.now()<deadline){
      this.signal.throwIfAborted();
      let window;
      probes++;
      try{
        window=await this.check(Math.max(1,Math.min(4000,Math.ceil(deadline-performance.now()))));
      }catch(e){
        // During a Space transition, AX and WindowServer can briefly disagree
        // on bounds. Never retry a lost foreground, permission or document.
        if(!['ambiguous','changed'].includes(e.message))throw e;
      }
      this.signal.throwIfAborted();
      if(performance.now()>=deadline)break;
      if(window){
        // Keynote can migrate a window to another Space while expanding.
        // Each probe checks the exact AXDocument; pin the SCWindow only
        // once it actually represents the requested fullscreen document.
        if(fullscreen)this.note('keynote.probe',{pid:window.pid,window_id:window.window_id,
          fullscreen:window.fullscreen,width:window.width,height:window.height});
        pid??=window.pid;
        if(window.pid!==pid)throw Error('Keynote window changed');
        // AXFullScreen can flip before the animation has settled. Require two
        // consecutive matching AX + ScreenCaptureKit observations.
        if(!fullscreen||(window.fullscreen&&previous?.fullscreen&&window.window_id===previous.window_id&&
          previous.width===window.width&&previous.height===window.height)){
          this.windowId=window.window_id;
          this.windowPid=window.pid;
          this.note('keynote.ready',{fullscreen,probes,window_ms:Math.round(performance.now()-start)});
          return {...window,app:'com.apple.Keynote',file:this.file};
        }
      }
      previous=window;
      await delay(60,undefined,{signal:this.signal});
    }
    throw Error('Keynote window did not settle before deadline');
  }
  async expand(){
    await invoke(this.binary,[this.file,'keynote','--fullscreen'],undefined,this.signal,4000);
  }
  async check(timeout=4000){
    const meta=await invoke(this.binary,[this.file,'keynote','--inspect'],undefined,this.signal,timeout);
    if(!meta.window_id||!meta.pid||!(meta.width>0&&meta.height>0)||
       (this.windowId&&this.windowId!==meta.window_id)||(this.windowPid&&this.windowPid!==meta.pid))
      throw Error('Keynote window changed');
    return meta;
  }
  async insert(index,p){
    const [count,title,body]=await this.send('insert',index,p.layout,p.title,p.body,p.cover?'cover':'regular');
    return {ok:p.title===title&&p.body===body,count:Number(count)};
  }
  async preview(show){
    if((await this.send(show?'preview':'hidePreview',0))[0]!=='confirmed')throw Error('Preview failed');
  }
  async replace(index,key,old,page){
    const [count,title,body]=await this.send('replace',index+1,key,old.title,old.body,page[key],old.cover?'cover':'regular');
    return {ok:title===page.title&&body===page.body,count:Number(count)};
  }
  async snapshot(index){
    const {png}=await invoke(this.binary,[this.file,'keynote','--snapshot'],undefined,this.signal,4000);
    const name='page-'+String(index+1).padStart(2,'0')+'.png';
    fs.writeFileSync(path.join(path.dirname(this.file),name),Buffer.from(png,'base64'),{flag:'wx'});
    this.note('snapshot',{index,name});
  }
  async matches(pages,verb='observe'){
    const values=await this.send(verb,pages.length,...pages.map(p=>p.cover?'cover':'regular'));
    return values.length===2*pages.length&&pages.every((p,i)=>
      p.title===values[i*2]&&p.body===values[i*2+1]);
  }
  async save(pages){
    if(!await this.matches(pages,'save'))throw Error('Keynote text changed before export');
    if(!fs.existsSync(this.file))throw Error('No Keynote file');
  }
  async export(count){
    if(fs.existsSync(this.output))throw Error('Refusing to replace existing export');
    const reply=await this.send('export',count,this.output);
    if(reply[0]!=='exported')throw Error('Keynote export not confirmed');
  }
  async verify(pages){
    return invoke('/usr/bin/python3',['-B',path.join(__dirname,'verify_pptx.py'),this.output],pages,this.signal);
  }
}
module.exports={Keynote};
