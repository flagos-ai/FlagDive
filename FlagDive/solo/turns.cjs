'use strict';
const {decide}=require('../intent.cjs');

// VAD only pauses. Neither recognition nor energy can supply edit arguments.
class SpeechGate {
  constructor({pause,finish,change}){
    Object.assign(this,{pause,finish,change});
    this.reset();
  }
  reset(){
    this.hot=0;this.quiet=0;this.listening=false;this.armed=false;
    this.limits={export:false};
    this.latest='';
    this.previewed=false;this.candidate=undefined;
  }
  input(buf,now){
    let power=0;
    for(let i=0;i<640;i+=2)power+=(buf.readInt16LE(i)/32768)**2;
    const rms=Math.sqrt(power/320);
    if(rms>.015){
      if(!this.hot)this.onset=now;
      this.hot++;this.quiet=0;
      if(this.hot===2){
        this.listening=true;
        if(this.armed){this.armed=false;this.pause('speech',this.onset)}
      }
    }else{
      this.hot=0;
      if(++this.quiet>=18)this.listening=false;
    }
    return Math.min(1,rms*6);
  }
  hypothesis(raw,end){
    this.latest=raw;
    const s=raw.normalize('NFKC').replace(/[\s，,。.!！、：:]/gu,'');
    // An incremental "正文别动" protects that object. A separate clause
    // ("正文，别动") or an independent stop must still abort immediately.
    const stopText=raw.replace(/(正\s*文|标\s*题)\s*别\s*动(?=\s*[了，,。.!！、：:]|\s*$)/gu,'$1不变');
    if(decide(stopText)==='stop'||/^(请|立即|马上|先)*(停止操作|停止|取消任务|停下|别动了?|不要再操作了)$/.test(s)){
      this.finish('voice_stop');return;
    }
    const uncertain=/[?？“”「」"]|如果|例如|比如|可不可以|可以吗|能否|是否|要不要/.test(raw);
    const noExport=/(?:不|别|无需|禁止|取消|暂停)(?:再|要|用|需|需要|直接|立刻|马上|先|自动|保存|并|或|和|及|进行|允许|去)*导出/.test(s);
    this.limits.export=!uncertain&&!noExport&&/导出/.test(s);
    this.limits.noAdd=/(?:不要|不再|别)(?:再)?(?:新?增|添?加)(?:新)?页?/.test(s);
    this.limits.keepBody=/正文(?:别动|别改|不变|不要动|不要改)/.test(s);
    // A title correction alone does not authorize writing pending steps.
    // Re-evaluate every incremental hypothesis, including retractions.
    this.limits.resume=!uncertain&&/(?:继续|接着)(?:做|写|完成|制作|生成|添加)/.test(s)&&
      !/(?:暂停|停下|取消|停止|不要|不用|先别|别再|不再)(?:再|往下)?(?:继续|接着|做|写|添加|制作|生成)/.test(s);
    this.limits.keepTitle=/标题(?:别动|不变|不要动)/.test(s);
    const positive=s.replace(/(?:不要|别|不用|不需要)(?:修改|改|更改)(?:标题|正文)/gu,'');
    const match=positive.match(/(?:只|仅)(?:把|修改|改)?(?:这|当前|本)?(?:一)?(?:页)?(?:的)?(标题|正文)/)||
      positive.match(/(?:把|修改|改一下|改下|更改|改)(?:这|当前|本)?(?:一)?(?:页)?(?:的)?(标题|正文)/)||
      positive.match(/(标题|正文)(?:改成|改为|换成)/);
    const field=match?(match[1]==='标题'?'title':'body'):undefined;
    if(field)this.limits.withdrawn=false;
    else if(this.limits.field)this.limits.withdrawn=true;
    if(field!==this.limits.field)this.limits.replaced=false;
    this.limits.field=field;
    if(!this.previewed&&!uncertain&&/^(?:请|先|帮我|把|麻烦|现在)*(?:(?:显示|打开)标题框|标题框打开)/.test(s)){
      this.candidate??=end;
      if(end-this.candidate>=250){this.previewed=true;this.change('preview')}
    }else this.candidate=undefined;
  }
}

// Each interruption retires the old control channel. Realtime currently does
// not echo a client generation on a model call. A new socket is an explicit
// fence, unlike a fixed sleep or a guessed timestamp.
class Generations {
  constructor(){this.id=0;this.current=new AbortController()}
  next(reason){
    const old=this.current;
    this.id++;
    this.current=new AbortController();
    old.abort(Error(reason));
  }
  guard(id){if(id!==this.id)throw Error('Superseded turn')}
}
// Count processed one-second units, not elapsed wall time. A tool in flight,
// unconsumed input or renewed speech suspends the wait. Speech output alone
// must never extend the deadline for a tool request.
class ProgressWatch {
  constructor(){this.reset()}
  reset(){this.since=null;this.warned=false}
  tick(unit,idle,max){
    if(!idle){this.reset();return}
    this.since??=unit;
    if(unit-this.since>=max)return 'timeout';
    if(unit-this.since>=7&&!this.warned){
      this.warned=true;
      return 'waiting';
    }
  }
}
// Realtime produces speech in one-second units, including silent packets.
// After export, wait for the spoken confirmation to finish. The tool gate
// remains closed and the reply cannot extend the task indefinitely.
class ReplyTail {
  start(now,enabled){
    this.limit=enabled?now+14000:undefined;
    this.until=now+(enabled?2600:1200);
  }
  bump(now){
    if(this.limit!==undefined)this.until=Math.min(this.limit,Math.max(this.until,now+1800));
  }
  expired(now){return this.until!==undefined&&now>=this.until}
}
module.exports={SpeechGate,Generations,ProgressWatch,ReplyTail};
