'use strict';

// Per-session navigation receipts. No frame data, window identifiers,
// application names or host-generated task steps leave the controller.
class ActionMemory {
  history=[];
  observations=new Map();
  notes=new Map();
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
  retain(store,stamp,text){
    store.delete(stamp);
    if(text)store.set(stamp,text);
    if(store.size>2)store.delete(store.keys().next().value);
  }
  observe(stamp,elements){
    if(Array.isArray(elements))
      this.retain(this.observations,stamp,elements.map(e=>e.text).filter(Boolean).join(' ').slice(0,128));
  }
  record(name,command,from,to,elements,note){
    this.observe(to,elements);
    // A note is model-authored data from the departing view. Never send
    // it to the OS. Commit it only after a verified window transition.
    if(from!==to&&note)this.retain(this.notes,from,note);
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
    return returned?'回到了刚才的窗口。跨应用连续切一步会往返，切两步可跳过上个应用。':
      command.key==='cmd+tab'?'画面只含窗口内容，不能凭白底认定是编辑器。再切一步会回原应用，要看其他应用可切两步。':
      name==='double_click'&&from===to?'双击后窗口未变，检查位置，不要原样重试。':undefined;
  }
  snapshot(stamp){
    const data=[...this.observations].filter(([k])=>k!==stamp).map(([,v])=>v);
    return {recent:[...this.history],edited:this.edited,
      ...(this.notes.size?{notes:[...this.notes.values()]}:{}),
      ...(data.length?{prior_visible_data:data}:{})};
  }
}

// The native endpoint has no text-injection channel. Only a recorded run
// may replay the identical PCM once. Never replay a tool or a write.
class RecordedRecovery {
  offset=0;
  started=false;
  constructor(pcm){this.pcm=pcm}
  get playing(){return this.started&&this.offset<this.pcm.length}
  begin({idle,ackIdle=false,pending,edited,stable,remaining}){
    if(this.started||idle<(ackIdle?6:13)||pending||edited||!stable||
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
