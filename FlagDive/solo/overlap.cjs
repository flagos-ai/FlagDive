'use strict';
// Named, disposable windows only. A spoken or partial reply never authorizes
// a write. Only a clear or a complete expression may reach the test calculator.
const {definitions,normalizeApp,parseKeys}=require('./tools.cjs');
const {verifiedNumber}=require('./early.cjs');
const {TableActions,tableTools,fromCells}=require('./table.cjs');
const {rowTag}=require('./guarded.cjs');
const {observeAfterInput,sameActions}=require('../../third_party/desktop-feedback/stream.cjs');
const refuse=status=>({ok:false,status});
const clearOnly=keys=>typeof keys==='string'&&/^\s*A?C\s*$/i.test(keys);

function overlapTools(actions){
  const [focus,calculate,save]=definitions(false);
  focus.description='听到明确切窗要求立刻调用，边听边看。只切换已授权的窗口。已在前台就直接读画面。';
  calculate.description='在前台计算器按键。用户已说出完整算式时直接调用，含清零和等号。若单独发了 C，收到 cleared 后只发带等号的完整算式。请从新画面读取结果。';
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
  idle=[];
  unchanged(key){
    if(!this.canWrite())return;
    this.idle.push(key);
    if(this.idle.length>4)this.idle.shift();
    // Give the model one chance to change strategy, then stop this attempt.
    if(!sameActions(this.idle)){this.warned=null;return}
    if(this.warned===key)this.stalled='no_progress';
    else if(!this.warned){
      this.warned=key;
      this.note('flow.loop',{count:this.idle.length});
    }
  }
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
    this.speechAt=end;
    this.tryReturn();
  }
  tryReturn(){
    if(this.returned||this.returnSince===undefined||this.speechAt-this.returnSince<350||
       !this.shouldReturn(this.spoken))return;
    const retained=this.value||(this.rowCheck.stable&&this.extract(this.rowCheck.tag));
    if(retained&&this.prepareReturn?.())this.returned=true;
  }
  shouldReturn(text){
    return !/[“”"「」?？]|不要|不用|别|如果|例如|比如|取消|停止|改成|等一下|先不|不对/.test(text)&&
      /切(?:换)?回文本编辑(?:[，。,.]|替换|用|把|将|$)/.test(text);
  }

  unchangedFocus(app,status){
    this.unchanged(status+':'+app);
    // A redundant focus is not a correction. Revalidate the outstanding
    // selector before reporting it again. Never repurpose it as an input.
    const row=this.conflict;
    if(row&&this.rowCheck.stable&&row===this.rowCheck.tag&&this.extract(row))
      return {...refuse('row_conflict'),requested_row:row,app};
    return {ok:true,status,app,display:this.value};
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
      if(!this.allowed.includes(app)||(app==='TextEdit'&&!this.seenSource))return refuse('scope');
      if(app==='TextEdit'&&this.allowed.includes('Calculator')&&!this.computed)
        return refuse('calculator_not_used');
      if(this.returned&&app!=='TextEdit'&&state.app==='TextEdit'&&(this.value||this.extract(this.rowCheck.tag))){
        return this.unchangedFocus(state.app,'source_retained');
      }
      if(state.app===app){
        if(app!=='TextEdit')this.seenSource=true;
        return this.unchangedFocus(app,'already_visible');
      }
      await this.focus(app,true);
      this.idle.length=0;
      return {ok:true,status:'visible',app,display:this.value};
    }
    if(!this.seenSource)return refuse('source_not_seen');
    if(name==='save_table'){
      if(!this.table||!this.canWrite())return refuse('listening');
      const selected=this.extract(args.row);
      this.conflict=null;
      this.note('table_selection',{origin:'tool',model_tag:rowTag(args.row),frames:this.observations.map(x=>x.id)});
      if(!selected){
        // Include only a stable spoken selector which exists in both
        // observations. Never edit on conflict or silently swap rows.
        const requested=this.rowCheck.stable&&this.rowCheck.tag;
        const rejected=rowTag(args.row)??'invalid';
        this.unchanged('row:'+rejected);
        this.repeats=this.rejected===rejected?this.repeats+1:1;
        this.rejected=rejected;
        if(this.repeats>=3)this.stalled='repeated_selector';
        if(requested&&this.extract(requested)){
          this.conflict=requested;
          return {...refuse('row_conflict'),requested_row:requested};
        }
        return refuse('spoken_row_label_required');
      }
      this.note('cells_verified',selected);
      const result=await this.save(selected.text);
      return result.ok?{ok:true,status:'saved',app:'TextEdit'}:refuse('check_text');
    }
    if(name==='calculator_keys'){
      if(state.app!=='Calculator'||this.computed||typeof args.keys!=='string')return refuse('check_expression');
      const prior=this.clearStep;
      const sameClear=s=>s.display==='0'&&this.fresh()&&this.latest.app==='Calculator'&&
        Number.isInteger(prior.epoch)&&this.latest.epoch===prior.epoch&&performance.now()-prior.at<=15000;
      if(prior&&!sameClear(state))return refuse('stale_view');
      if(clearOnly(args.keys)){
        if(!prior){
          this.note('initial_calculator',{display:state.display});
          await this.clearCalculator();
          await this.waitFrame('Calculator',performance.now());
          const read=await this.current('Calculator');
          if(read.display!=='0'||!this.fresh()||this.latest.app!=='Calculator'||this.latest.epoch!==view.epoch)
            throw Error('clear view changed');
          this.clearStep={epoch:view.epoch,at:performance.now()};
          this.idle.length=0;
        }else this.unchanged('calculator:cleared');
        return {ok:true,status:'cleared',app:state.app};
      }
      if(!parseKeys(args.keys)||(!prior&&!/^\s*A?C/i.test(args.keys)))return refuse('check_expression');
      // A separate clear is already verified. Do not press it twice, concatenate
      // incomplete digits, or accept the model's proposed answer as evidence.
      const keys=prior?args.keys.normalize('NFKC').replace(/\s/g,'').replace(/^A?C/i,''):args.keys;
      await this.compute(keys,prior?s=>{
        if(!sameClear(s))throw Error('calculator changed after clear');
      }:undefined);
      const sample=await observeAfterInput(signal,()=>this.current('Calculator'),
        s=>verifiedNumber(args.keys,s)!==null);
      if(!sample)throw Error('unverified calculator display');
      this.value=verifiedNumber(args.keys,sample);
      this.idle.length=0;
      this.note('display_verified',{value:this.value});
      return {ok:true,status:'calculated',app:state.app,display:this.value};
    }
    if(name!=='save_text'||!this.canWrite())return refuse('listening');
    if(this.allowed.includes('Calculator')){
      if(!this.computed||this.value==null)return refuse('calculator_not_used');
      if(this.value!==args.text)return refuse('check_display');
    }
    const result=await this.save(args.text);
    return result.ok?{ok:true,status:'saved',app:'TextEdit'}:refuse('check_text');
  }
}

// One-shot reminders carry no arguments. A trailing silence slot follows
// the final PCM packet in order. Never cross an open tool/receipt boundary.
class Continuation {
  used=new Set();
  waitUntil=0;
  observe(owner,frame){
    if(!owner?.target)return;
    if(owner.target===frame.app)owner.epoch??=frame.epoch;
    if(owner.epoch!==undefined&&(owner.target!==frame.app||owner.epoch!==frame.epoch))
      owner.expired=true;
  }
  confirm(owner,result){
    if(!result.ok&&result.status==='calculator_not_used')owner.blocked=result.status;
    // A confirmed foreground and an unresolved selector can coexist.
    owner.confirmed=!!owner.target&&owner.target===result.app&&
      (result.ok||result.status==='row_conflict');
  }
  // One complete dependent call, only within the same response. A
  // save must arrive after speech, never park it to wait for consent.
  defer(id,name,args,owner,ended,now,response){
    if(this.next||!owner?.target||owner.signal.aborted||owner.expired||
       (owner.id&&(!response||response!==owner.response)))return false;
    // A local focus and a matching model request can race. Admit the
    // complete request after focus is confirmed, for a no-op readback.
    const joining=!owner.id&&name==='switch_app'&&typeof args.app==='string'&&
      normalizeApp(args.app)===owner.target;
    const allowed=joining||owner.target==='Calculator'&&(!owner.calculating||owner.clearing)&&name==='calculator_keys'||
      ended&&owner.target==='Preview'&&name==='save_table'||
      owner.calculating&&!owner.clearing&&(ended&&name==='save_text'||
        name==='switch_app'&&typeof args.app==='string'&&normalizeApp(args.app)==='TextEdit')||
      ended&&owner.target==='TextEdit'&&['save_text','save_table'].includes(name);
    if(!allowed)return false;
    this.next={id,name,args,owner,now,response};
    return true;
  }
  release(owner,frame,now){
    const next=this.next;
    this.next=null;
    if(!next)return;
    const valid=!next.expired&&!owner.expired&&owner===next.owner&&!owner.signal.aborted&&owner.confirmed&&
      owner.target===frame?.app&&now-next.now<=1500&&now-frame.captured<450&&
      Number.isInteger(owner.epoch)&&frame.epoch===owner.epoch;
    const blocked=!next.expired&&!owner.expired&&owner===next.owner&&!owner.signal.aborted&&
      next.name==='save_text'&&now-next.now<=1500&&owner.blocked;
    return {...next,valid:!!valid,reason:blocked||'stale_view'};
  }
  drained(voice,verified,elapsed){
    if(verified&&[...voice.calls.values()].every(state=>state==='applied'))return true;
    if(elapsed>=8000)throw Error('unconsumed terminal receipts');
    return false;
  }
  response({kind,response_id:id,status}){
    if(kind==='response.created'){
      this.proposalResponse=null;
      if(this.next&&this.next.response!==id)this.next.expired=true;
      this.speaking=id;
    }
    if(kind==='response.done'){
      if(this.next&&this.next.response===id&&['cancelled','failed','incomplete'].includes(status))
        this.next.expired=true;
      if(this.speaking===id)this.speaking=null;
    }
  }
  result(result,at,unchanged=false){
    this.after=at;
    this.denied=!result.ok;
    this.noChange=unchanged||result.status==='source_retained';
  }
  applied(unit){
    // Omni may emit a new FC *after* the receipt in the same decode unit.
    this.waitUntil=Math.max(this.waitUntil??0,Number(unit.slice(5))+1);
  }
  due(voice,{busy,ended,source,fresh,terminal}){
    if(!voice.canRemind||busy||terminal||!fresh||voice.units<this.waitUntil||
       [...voice.calls.values()].some(state=>state!=='applied'))return;
    if(!ended){
      if(!source||this.used.has('rtc.stage'))return;
      this.used.add('rtc.stage');
      return 'rtc.stage';
    }
    // Put the end marker alongside the last audio in the current unit,
    // rather than spending another second of silence to deliver it. This
    // is a request for a decision. It cannot release a held edit.
    if(voice.units*16000<ended&&
       (!this.waitUntil||!source||this.denied||voice.samples!==ended||(voice.units+1)*16000<=ended))return;
    let kind=this.denied?'rtc.retry':source?'rtc.resume':'rtc.speech_end';
    if(this.used.has(kind)){
      const repeat=this.noChange&&this.waitUntil>this.last;
      // A long spoken answer need not block a decision indefinitely. Only
      // use event identity and time, never the words as tool arguments.
      const elapsed=voice.units-Math.max(this.last,this.waitUntil);
      // An FC-only response may stay open until input EOS. After the last
      // tool in this response was consumed it is not evidence of speech.
      const silent=voice.quiet&&this.waitUntil>0&&this.proposalResponse===this.speaking;
      const blocked=this.speaking&&!(elapsed>=3&&(silent||this.speaking===this.narrator));
      if(this.used.has('rtc.remind')||(!repeat&&(blocked||voice.units-this.last<3)))return;
      kind='rtc.remind';
    }
    this.last=voice.units;
    this.used.add(kind);
    return kind;
  }
}
module.exports={OverlapActions,overlapTools,Continuation,clearOnly};
