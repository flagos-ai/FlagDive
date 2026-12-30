'use strict';

// Per-session navigation receipts. No frame data, window identifiers,
// application names or host-generated task steps leave the controller.
class ActionMemory {
  history=[];
  observations=new Map();
  lastWrite=null;
  privateSteps=[];
  edited=false;
  check(command,stamp){
    if(command.action==='type'&&this.lastWrite?.stamp===stamp&&this.lastWrite.text===command.text)
      throw Error('Duplicate write');
    const last=this.privateSteps.at(-1);
    const key=this.key(command);
    if(!key)return;
    if(last?.key===key&&last.from===stamp&&last.to===stamp)
      throw Error('Repeated selection');
    if(this.privateSteps.filter(e=>e.from===stamp&&e.key===key).length>=2)
      throw Error('Repeated route');
  }
  key(c){
    if(['click','double_click'].includes(c.action))return [c.action,c.x,c.y].join(':');
    if(c.action==='key'&&['cmd+tab','cmd+tab+tab','cmd+backtick'].includes(c.key))return c.key;
  }
  record(name,command,from,to,elements){
    // Only B has scoped AX text. Carry up to two previously returned
    // observations across a switch. Treat it as data, never as actions.
    if(Array.isArray(elements)){
      const text=elements.map(e=>e.text).filter(Boolean).join(' ').slice(0,128);
      this.observations.delete(to);
      if(text)this.observations.set(to,text);
      if(this.observations.size>2)this.observations.delete(this.observations.keys().next().value);
    }
    const key=this.key(command);
    const previous=this.privateSteps.at(-1);
    const returned=from!==to&&previous?.from===to&&previous.to===from;
    this.privateSteps.push({key,from,to});
    if(this.privateSteps.length>6)this.privateSteps.shift();
    if(command.action==='type'||(command.action==='key'&&!key)){
      this.edited=true;
      this.lastWrite=command.action==='type'?{stamp:to,text:command.text}:null;
    }
    const action=command.action==='key'?command.key:name;
    this.history.push(action+(from===to?'':'→'));
    if(this.history.length>4)this.history.shift();
    return returned?'回到刚才的窗口。请检查是否切错应用。':
      name==='double_click'&&from===to?'双击后窗口未变，检查位置，不要原样重试。':undefined;
  }
  snapshot(stamp){
    const data=[...this.observations].filter(([k])=>k!==stamp).map(([,v])=>v);
    return {recent:[...this.history],edited:this.edited,...(data.length?{prior_visible_data:data}:{})};
  }
}

// The native endpoint has no text-injection channel. Only a recorded run
// may replay the identical PCM once. Never replay a tool or a write.
class RecordedRecovery {
  offset=0;
  started=false;
  constructor(pcm){this.pcm=pcm}
  get playing(){return this.started&&this.offset<this.pcm.length}
  begin({idle,pending,edited,stable,remaining}){
    if(this.started||idle<=12||pending||edited||!stable||
       remaining<Math.ceil(this.pcm.length/32000)+8)return false;
    this.started=true;
    return true;
  }
  fill(buf){
    if(!this.playing)return false;
    this.offset+=this.pcm.copy(buf,0,this.offset);
    return !this.playing;
  }
}
module.exports={ActionMemory,RecordedRecovery};
