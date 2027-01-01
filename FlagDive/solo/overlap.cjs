'use strict';
// Named, disposable windows only. A spoken or partial reply never authorizes
// a write. Calculator keys require a complete expression on a test calculator.
const {definitions,normalizeApp,parseKeys}=require('./tools.cjs');
const {verifiedNumber}=require('./early.cjs');
const {TableActions,tableTools,fromCells}=require('./table.cjs');
const {rowTag}=require('./guarded.cjs');
const refuse=status=>({ok:false,status});

function overlapTools(actions){
  const [focus,calculate,save]=definitions(false);
  focus.description='听到明确切窗要求立刻调用，边听边看。只切换已授权的窗口。已在前台就直接读画面。';
  calculate.description='在前台计算器按键。用户已说出完整算式时直接调用，含清零和等号。请从新画面读取结果。';
  save.description='听完整条指令后，直接传入用户要求的最终纯文本。自动返回文本编辑，替换全文并按 Command S 核验。禁止传入解释、命令或占位符。';
  if(actions?.table&&actions.allowed.includes('Preview')){
    const transfer=tableTools()[0];
    transfer.description='按用户口述的行号提取并保存。已读表格切窗后仍有效，工具按原话选列并格式化，自动返回文本编辑、替换全文、按 Command S。切窗本身不会写入。';
    transfer.parameters.properties.row.description='只填语音里的行号，即首列的字母和数字。不要填编号、其他列的值或整行。';
    return [transfer,focus];
  }
  return [focus,calculate,save];
}

class OverlapActions extends TableActions {
  // The typed value never comes from a response transcript. Resolve a
  // requested extraction against two observations of the same grant.
  extract(row){
    if(typeof row!=='string'||row.length>64)return;
    const tag=rowTag(row);
    if(!tag||!this.rowCheck.matches(tag)||this.observations.length!==2)return;
    const [a,b]=this.observations.map(o=>fromCells(o.cells,tag,this.spoken));
    if(a&&JSON.stringify(a)===JSON.stringify(b))return a;
  }
  hypothesis(text,end){
    super.hypothesis(text,end);
    if(!this.table||this.returned||!this.seenSource||!this.shouldReturn(this.spoken)){
      this.returnSince=undefined;return;
    }
    this.returnSince??=end;
    const retained=this.value||(this.rowCheck.stable&&this.extract(this.rowCheck.tag));
    if(retained&&end-this.returnSince>=350&&this.prepareReturn?.())this.returned=true;
  }
  shouldReturn(text){
    return !/[“”"「」?？]|不要|不用|别|如果|例如|比如|取消|停止|改成|等一下|先不|不对/.test(text)&&
      /切(?:换)?回文本编辑(?:[，。,.]|替换|用|把|将|$)/.test(text);
  }

  get waitForEditorFrame(){return true}
  shown(f){super.shown(f);this.latest=f}
  fresh(){return this.latest&&performance.now()-this.latest.captured<450}
  async call(name,args,signal){
    this.signal=signal;this.check();
    if(this.saved||this.written||this.stalled)return refuse('closed');
    if(++this.count>10){
      this.stalled='action_limit';
      return refuse('closed');
    }
    if(!this.fresh())return refuse('stale_view');
    const view=this.latest;
    const state=await this.current(view.app);
    if(!this.fresh()||this.latest.app!==view.app||this.latest.epoch!==view.epoch)return refuse('stale_view');
    if(name==='switch_app'){
      const app=normalizeApp(args.app);
      if(!this.allowed.includes(app)||(app==='TextEdit'&&(!this.seenSource||
          (this.allowed.includes('Calculator')&&!this.computed))))return refuse('scope');
      if(this.returned&&app!=='TextEdit'&&state.app==='TextEdit'&&(this.value||this.extract(this.rowCheck.tag)))
        return {ok:true,status:'source_retained',app:state.app,display:this.value};
      if(state.app!==app)await this.focus(app,true);
      else if(app!=='TextEdit')this.seenSource=true;
      return {ok:true,status:'visible',app,display:this.value};
    }
    if(!this.seenSource)return refuse('source_not_seen');
    if(name==='save_table'){
      if(!this.table||!this.canWrite())return refuse('listening');
      const selected=this.extract(args.row);
      this.note('table_selection',{origin:'tool',model_tag:rowTag(args.row),frames:this.observations.map(x=>x.id)});
      if(!selected){
        // Include only a stable spoken selector which exists in both
        // observations. Never edit on conflict or silently swap rows.
        const requested=this.rowCheck.stable&&this.rowCheck.tag;
        const rejected=rowTag(args.row)??'invalid';
        this.repeats=this.rejected===rejected?this.repeats+1:1;
        this.rejected=rejected;
        if(this.repeats>=3)this.stalled='repeated_selector';
        if(requested&&this.extract(requested))
          return {...refuse('row_conflict'),requested_row:requested};
        return refuse('spoken_row_label_required');
      }
      this.note('cells_verified',selected);
      const result=await this.save(selected.text);
      return result.ok?{ok:true,status:'saved',app:'TextEdit'}:refuse('check_text');
    }
    if(name==='calculator_keys'){
      if(state.app!=='Calculator'||this.computed||!/^\s*(?:AC|C)/i.test(args.keys)||!parseKeys(args.keys))
        return refuse('check_expression');
      await this.compute(args.keys);
      this.value=verifiedNumber(args.keys,await this.current('Calculator'));
      if(this.value===null)throw Error('unverified calculator display');
      this.note('display_verified',{value:this.value});
      return {ok:true,status:'calculated',app:state.app,display:this.value};
    }
    if(name!=='save_text'||!this.canWrite())return refuse('listening');
    if(this.allowed.includes('Calculator')&&this.value!==args.text)return refuse('check_display');
    const result=await this.save(args.text);
    return result.ok?{ok:true,status:'saved',app:'TextEdit'}:refuse('check_text');
  }
}

// One-shot reminders carry no action arguments. Let the
// last speech unit and all preceding receipts reach the model before nudging.
class Continuation {
  used=new Set();
  // Single dependent on a focus request, only in the same live turn. A
  // save must arrive after speech, never park it to wait for consent.
  defer(id,name,args,owner,ended,now){
    if(this.next||!owner?.target||owner.signal.aborted)return false;
    const allowed=owner.target==='Calculator'&&name==='calculator_keys'||
      ended&&owner.target==='TextEdit'&&['save_text','save_table'].includes(name);
    if(!allowed)return false;
    this.next={id,name,args,owner,now};
    return true;
  }
  release(owner,frame,now){
    const next=this.next;
    this.next=null;
    if(!next)return;
    const valid=!next.expired&&owner===next.owner&&!owner.signal.aborted&&owner.confirmed&&
      owner.target===frame?.app&&now-next.now<=1500&&now-frame.captured<450;
    return {...next,valid:!!valid};
  }
  drained(voice,verified,elapsed){
    if(verified&&[...voice.calls.values()].every(state=>state==='applied'))return true;
    if(elapsed>=8000)throw Error('unconsumed terminal receipts');
    return false;
  }
  response({kind,response_id:id}){
    if(kind==='response.created')this.speaking=id;
    if(kind==='response.done'&&this.speaking===id)this.speaking=null;
  }
  due(voice,{busy,ended,source,fresh,terminal}){
    if(!voice.canRemind||busy||terminal||!fresh||voice.units*16000<ended||
       [...voice.calls.values()].some(state=>state!=='applied'))return;
    if(!ended){
      if(!source||this.used.has('rtc.stage'))return;
      this.used.add('rtc.stage');
      return 'rtc.stage';
    }
    let kind=this.denied?'rtc.retry':source?'rtc.resume':'rtc.speech_end';
    if(this.used.has(kind)){
      if(this.speaking||voice.units-this.last<3||this.used.has('rtc.remind'))return;
      kind='rtc.remind';
    }
    this.last=voice.units;
    this.used.add(kind);
    return kind;
  }
}
module.exports={OverlapActions,overlapTools,Continuation};
