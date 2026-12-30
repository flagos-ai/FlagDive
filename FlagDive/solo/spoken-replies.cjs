'use strict';

// Output audio and transcripts can overlap across response items. Hold only
// playback, never the Pi dispatch path. Only original 24 kHz PCM can leave here.
const maxBytes=48000*8;
// Catch spoken or split identifiers as well as their literal wire spelling.
const toolNames=/(?:addslide|editkeynote|replacetext|requestplan|readback|observe|toolcall|callid|focus|click|switchapp|savetext|calculatorkeys|calculateandsave|savetable|writeandexportpptx|\btype\b)/iu;
const internal=/[|｜<>{}\[\]`_\\]|参数|调用|工具|字段|格式错误|分隔|分割符|竖[线杠]|竖直线|半角|全角|转义|校验|语法|引号|重试|提交|回执|接口|占位符|指令格式|字符串|代码块|函数|专名|分号|斜杠|分界符|(?:addslide|replacetext|toolcall|function|argument|parameter|schema|layout|eyebrow|subtitle|focus\d|body|title|export|json|xml|field|invalid|error)/iu;
const completion=/已经|已(?:经|为|帮|将|按|完成|成功|修改|改|保存|添加|导出|生成|做|写|创建)|完成了|完毕|做好了|改好了|成功(?:导出|保存|修改)|(?:导出|保存|修改|添加|写入|创建|生成)(?:成功|完成|好了|了)/u;
function policy(text,verified){
  if(typeof text!=='string'||!text.trim()||text.length>180)return 'unverified';
  const flat=text.normalize('NFKC').replace(/[\s\p{Cf}]+/gu,'');
  if(internal.test(flat)||toolNames.test(flat))return 'internal';
  if(!verified&&completion.test(flat))return 'premature';
  return '';
}
class SpokenReplies {
  constructor(note){
    this.note=note;
    this.items=new Map();
    this.out=[];
    this.bytes=0;
    this.verified=false;
  }
  retry(){
    this.retrying=true;
    for(const item of this.items.values())item.block='retry';
  }
  confirm(){
    this.verified=true;
    this.retrying=false;
  }
  receive(e){
    const id=e.item_id;
    if(!id||typeof id!=='string'||id.length>240)return;
    let item=this.items.get(id);
    if(!item){
      if(this.items.size>=4)return;
      item={pcm:[],bytes:0,text:'',verified:this.verified,block:this.retrying?'retry':''};
      this.items.set(id,item);
    }
    if(e.type==='response.output_audio_transcript.delta'){
      if(typeof e.delta!=='string'||item.text.length+e.delta.length>180)item.block='unverified';
      else item.text+=e.delta;
    }else if(e.type==='response.output_audio.delta'){
      if(item.block)return;
      const n=typeof e.delta==='string'?Buffer.byteLength(e.delta,'base64'):0;
      if(!n||n%2||n>96000||item.bytes+n>maxBytes){item.block='size';return}
      item.bytes+=n;
      item.pcm.push(Buffer.from(e.delta,'base64'));
    }else if(e.type==='response.output_audio.done')item.ended=true;
    else if(e.type==='response.output_audio_transcript.done'){
      item.final=typeof e.transcript==='string'?e.transcript:'';
    }
    if(!item.ended||item.final===undefined)return;
    this.items.delete(id);
    const reason=item.block||policy(item.text,item.verified)||policy(item.final,item.verified)||
      (item.final.trim()!==item.text.trim()||!item.bytes?'unverified':'')||
      (this.bytes+item.bytes>maxBytes?'backlog':'');
    if(reason){this.note('reply.blocked',{reason});return}
    this.note('reply.released',{ms:Math.round(item.bytes/48),verified:item.verified});
    this.out.push(Buffer.concat(item.pcm));
    this.bytes+=item.bytes;
  }
  // Called on the existing 20 ms media clock. Keep at most a small lead in
  // the native player so an interruption can still stop it immediately.
  pump(play){
    if(!this.bytes)return;
    const head=this.out[0],slice=head.subarray(0,960);
    this.bytes-=slice.length;
    if(slice.length===head.length)this.out.shift();
    else this.out[0]=head.subarray(slice.length);
    return play(slice.toString('base64'));
  }
  clear(){this.items.clear();this.out=[];this.bytes=0}
}
module.exports={SpokenReplies};
