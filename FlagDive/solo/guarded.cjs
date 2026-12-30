'use strict';
// No microphone, speaker or second model. The optional status clip is
// synthesized offline and inserted only into silence after the user's WAV.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {QuickActions,quickTools}=require('./early.cjs');
const status='系统提示，尚未写入，请直接调用工具。';
function statusPCM(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'FlagDive-status-'));
  const aiff=path.join(dir,'notice.aiff'), wav=path.join(dir,'notice.wav');
  try{
    execFileSync('/usr/bin/say',['-v','Tingting','-r','260','-o',aiff,status],{timeout:6000});
    execFileSync('/usr/bin/afconvert',['-f','WAVE','-d','LEI16@16000','-c','1',aiff,wav],{timeout:6000});
    const b=fs.readFileSync(wav),pos=b.indexOf('data',36);
    if(pos<0||b.readUInt32LE(24)!==16000||b.readUInt16LE(22)!==1||b.readUInt16LE(34)!==16)
      throw Error('bad status audio');
    const pcm=b.subarray(pos+8,pos+8+b.readUInt32LE(pos+4));
    if(!pcm.length||pcm.length>32000*10)throw Error('bad status length');
    return pcm;
  }finally{
    for(const file of [aiff,wav])fs.rmSync(file,{force:true});
    fs.rmdirSync(dir);
  }
}
class Reminder {
  constructor(pcm,note){this.pcm=pcm;this.note=note;this.offset=0}
  fill(frame,elapsed,eligible){
    if(this.done||elapsed<4200)return;
    if(!eligible){
      if(this.offset){this.done=true;this.note('reminder_cancelled',{sent_ms:this.offset/32})}
      return;
    }
    if(!this.offset)this.note('reminder_start',{text:status,duration_ms:this.pcm.length/32});
    this.offset+=this.pcm.copy(frame,0,this.offset,this.offset+frame.length);
    if(this.offset===this.pcm.length){this.done=true;this.note('reminder_end',{})}
  }
}
function rowTag(text){
  const t=text.normalize('NFKC').toUpperCase().replace(/\s/g,'');
  const m=[...t.matchAll(/(?:^|[^A-Z0-9])([A-Z])[-－]?(\d{1,4}|[一二三四五六七八九])(?![\d一二三四五六七八九十])/g)];
  if(m.length!==1)return null;
  const [,letter,digit]=m[0];
  return letter+(/^\d+$/.test(digit)?digit:'〇一二三四五六七八九'.indexOf(digit));
}
// Only a stable letter/number token can veto a conflicting proposal. A partial
// transcript can never select a value, edit a file or change tool arguments.
class RowCheck {
  observe(text,end){
    const tag=rowTag(text);
    if(!tag||tag!==this.tag){this.tag=tag;this.since=end;this.stable=false}
    else if(end-this.since>=400)this.stable=true;
  }
  matches(tag){return !this.stable||this.tag===tag}
}
function guardedTools(){
  const tools=quickTools(),save=tools[0];
  save.description='请直接调用这个工具完成读表并保存。先从语音确定行号，在画面上对准该行，然后按列标题横向读取指定字段。必须调用才能写入。自动切回、替换全文、按 Command S 并核实文件。禁止口头代替。';
  save.parameters.properties={row:{type:'string',description:'原话要求的行号，字母加阿拉伯数字。用于核对，不写入文档。'},...save.parameters.properties};
  save.parameters.required=['row','text'];
  return tools;
}
class GuardedActions extends QuickActions {
  constructor(opts){super(opts);this.rowCheck=new RowCheck()}
  async call(name,args,signal){
    if(name==='save_text'){
      const raw=typeof args.row==='string'?args.row.trim():'';
      const tag=/^[a-zA-ZＡ-Ｚａ-ｚ][\s-]?(?:[0-9０-９]{1,4}|[一二三四五六七八九])$/.test(raw)?rowTag(raw):null;
      const accepted=!!tag&&this.rowCheck.matches(tag);
      this.note('row_check',{available:!!this.rowCheck.stable,accepted});
      if(!accepted||Object.keys(args).length!==2||!Object.hasOwn(args,'text')){
        return {ok:false,message:'行号缺失或与用户语音不一致。请重新核对原始语音和画面，再调用 save_text，传入 row 和 text。'};
      }
      args={text:args.text};
    }
    return super.call(name,args,signal);
  }
}
module.exports={GuardedActions,guardedTools,Reminder,statusPCM,RowCheck,rowTag};
