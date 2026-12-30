'use strict';
// Optional native profile for the guarded, single-turn voice bench. No model
// besides MiniCPM-o receives the screen. The local listener emits app names,
// withdrawal and stop events only. It never supplies tool arguments for edits.
const {Actions,normalizeApp,parseKeys}=require('./tools.cjs');
const {Listener}=require('../intent.cjs');
const os=require('node:os'), path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');

function spec(name,description,field,help){
  return {name,description,parameters:{type:'object',properties:{[field]:{type:'string',description:help}},required:[field]}};
}
function quickTools(){
  return [
    spec('save_text','用户要求把画面中的信息写入文档时，直接调用此工具。当前屏幕已实时共享。自己核对行号和列标题，只提取指定字段。自动切回文本编辑、替换全文、按 Command S、核实写盘。无需先切回或口头解释。','text','严格按用户要求拼成的最终内容。保留指定分隔符。只传要写入的文字。'),
    spec('calculate_and_save','用户要求在计算器计算并把结果保存到文本编辑时，直接调用。自动切到计算器、清零、按键、读取显示值，去除千分位，切回编辑器替换全文并按 Command S 验证。','keys','只传用户说的算式按键串，清零用 C，乘除用 * /，末尾用等号。'),
    spec('switch_app','仅在看不到来源时切到预览或计算器。来源通常已提前切好。画面已在眼前时请直接调用保存工具。','app','来源应用名，预览或计算器。')
  ];
}
const normalizeMath=s=>s.normalize('NFKC').replace(/[\s,]/gu,'').replace(/[×xX]/g,'*').replace(/÷/g,'/').replace(/−/g,'-');
// Bind the display to the actual expression. Never evaluate model text or
// compute a substitute result locally. Reject partial, stale and error output.
function verifiedNumber(keys,s){
  const expr=normalizeMath(keys).replace(/^(AC|C)/i,'').replace(/=$/,'');
  if(!s.expression||!s.display||normalizeMath(s.expression).replace(/=$/,'')!==expr)return null;
  if(!/^[−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s.display))return null;
  return normalizeMath(s.display);
}
const invalid=message=>({ok:false,message});
class QuickActions extends Actions {
  get waitForEditorFrame(){return true}
  get previewPrompt(){return '请核对行号和列标题，读取同一行的指定列。现在调用 save_text 并传入最终文本，自动切回并保存。'}
  async call(name,args,signal){
    this.signal=signal;this.check();
    if(this.saved||this.written||++this.count>8)return invalid('任务已结束或达到调用上限');
    const def=quickTools().find(x=>x.name===name);
    const key=def?.parameters.required[0];
    if(!key||!Object.hasOwn(args,key)||Object.keys(args).length!==1||
       typeof args[key]!=='string'||!args[key].trim()||args[key].length>96)
      return invalid('只传声明的参数');
    if(name==='switch_app'){
      const app=normalizeApp(args.app);
      if(!this.allowed.includes(app)||app==='TextEdit')return invalid('请留在来源画面，直接调用保存工具，自动切回文稿。');
      const current=await this.current();
      if(!this.seenSource||current.app!==app)await this.focus(app,true);
      return {ok:true,app,message:app==='Preview'?this.previewPrompt:'现在请调用 calculate_and_save 传入原算式。'};
    }
    if(!this.canWrite())return invalid('请听完用户指令再提交');
    if(name==='save_text'){
      if(!this.allowed.includes('Preview'))return invalid('需要先在计算器操作。请调用 calculate_and_save。');
      if(!this.seenSource)return invalid('请先切到预览核对原图。');
      await this.current('Preview');
      return this.save(args.text);
    }
    if(!this.allowed.includes('Calculator'))return invalid('计算器超出本轮授权');
    const keys=args.keys.trim().toUpperCase().replace(/\s/g,'');
    const sequence=/^(?:AC|C)/.test(keys)?keys:'C'+keys;
    if(!parseKeys(sequence))return invalid('请核实按键，使用数字、一个运算符和末尾等号。');
    if(!this.seenSource||(await this.current()).app!=='Calculator')await this.focus('Calculator',true);
    const result=await this.compute(sequence);
    if(!result.ok)return result;
    const a=verifiedNumber(sequence,await this.current('Calculator'));
    await delay(80);
    const b=verifiedNumber(sequence,await this.current('Calculator'));
    if(a===null||a!==b)throw Error('unverified calculator result');
    this.note('display_verified',{value:b});
    return this.save(b);
  }
}

class EarlyFocus {
  constructor({note,allowed,focus,cancel,enabled,recognizer,onHypothesis}){
    Object.assign(this,{note,allowed,focus,cancel,enabled});
    this.listener=recognizer||new Listener((event,data)=>this.accept(event,data),
        process.env.SKY_LOCAL_SPEECH||path.join(os.homedir(),'Applications/SkyCPM.app/Contents/MacOS/LocalSpeech'),onHypothesis);
    this.sent=0;
  }
  input(frame,last){
    if(this.closed||this.ended)return;
    if(!this.sent)this.listener.begin();
    this.listener.input(frame);
    this.sent+=20;
    if(last){this.ended=true;this.listener.finish();this.note('voice_fed',{sent_ms:this.sent})}
  }
  accept(event,data={}){
    if(this.closed)return;
    this.note(event,{app:data.app,sent_ms:this.sent});
    if(event==='voice_stop'||(event==='withdraw'&&this.used)){
      this.close();this.cancel(event);return;
    }
    if(event!=='intent'||this.used||this.ended||!this.enabled())return;
    const app=({preview:'Preview',calculator:'Calculator'})[data.app];
    if(!app||!this.allowed.includes(app))return;
    this.used=true;
    this.note('early_focus',{app});
    this.focus(app);
  }
  close(){this.closed=true;this.listener.close()}
}
module.exports={quickTools,QuickActions,EarlyFocus,verifiedNumber};
