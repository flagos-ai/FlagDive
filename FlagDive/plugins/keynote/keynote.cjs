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
    let err,expanded=false;
    for(let i=0;i<16;i++){
      await delay(280);
      this.signal.throwIfAborted();
      try{
        if(fullscreen&&!expanded){
          await invoke(this.binary,[this.file,'keynote','--fullscreen'],undefined,this.signal,4000);
          expanded=true;
          await delay(1400);
        }
        const window=await this.check();
        if(fullscreen&&!window.fullscreen)throw Error('Keynote did not enter full screen');
        this.windowId=window.window_id;
        return {...window,app:'com.apple.Keynote',file:this.file};
      }catch(e){err=e}
    }
    throw err;
  }
  async check(){
    const meta=await invoke(this.binary,[this.file,'keynote','--inspect'],undefined,this.signal,4000);
    if(!meta.window_id||(this.windowId&&this.windowId!==meta.window_id))throw Error('Keynote window changed');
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
