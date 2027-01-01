'use strict';
// The model owns the plan, reads the pixels, and supplies every value. This
// driver cannot invoke the Desktop planner, other models, OCR or a shell.
const fs=require('node:fs');
const {setTimeout:delay}=require('node:timers/promises');
const resources='/Applications/CPM-o Desktop.app/Contents/Resources/';
function tool(name,description,key,help){
 return {name,description,parameters:{type:'object',properties:{[key]:{type:'string',description:help}},required:[key]}};
}
const schema=[
 tool('switch_app','切换到指定的已打开的电脑应用。用户让你操作电脑时立即调用。实时视频是当前窗口，每秒更新。切换成功后你要自己读取新画面、记住用户要的内容，然后继续调用工具完成剩余操作，不要口述计划。','app','应用名，只能是预览、计算器或文本编辑。'),
 tool('calculator_keys','在当前计算器中按顺序按键。请传入用户要求的算式，包含清零键C和等号。自己从更新后的计算器画面读取结果。','keys','计算器按键串。可用 C、数字、小数点、+、-、*、/、=。'),
 tool('save_text','切回文本编辑，用你给出的纯文本替换已打开文档的全文并按Command S保存。需要保存时请直接调用一次。必须自己从画面读取并按用户要求整理好最终内容，禁止填写操作指令或描述。','text','用户要求的最终文字本身。只含应写入文档的内容，不能是任务描述。')
];
function definitions(remember){
 const entries=structuredClone(schema);
 if(remember){
   const p=entries[0].parameters;
   p.properties.objective={type:'string',description:'本次操作要完成的目标。请根据用户原话准确写下关键标识（如行号、列名）、格式、算式等，以便切窗后继续执行。字母数字不能遗漏。'};
   p.required.push('objective');
 }
 return entries;
}
const names=new Map([
 ['preview','Preview'],['预览','Preview'],['计算器','Calculator'],['calculator','Calculator'],
 ['文本编辑','TextEdit'],['textedit','TextEdit'],['texteditor','TextEdit'],
 ['text edit','TextEdit'],['text editor','TextEdit']
]);
const normalizeApp=name=>names.get(name.normalize('NFKC').trim().toLowerCase());
function editorReady(state,text){
 return state.app==='TextEdit'&&state.text===text&&state.caretAtEnd===true&&state.selectedAll!==true;
}
function parseKeys(x){
 const keys=x.normalize('NFKC').toUpperCase().replace(/\s/g,'').replace(/×|X/g,'*').replace(/÷/g,'/').replace(/^AC/,'C');
 if(!/^C?\d{1,9}(?:\.\d{1,8})?[+*/-]\d{1,9}(?:\.\d{1,8})?=$/.test(keys))return null;
 return [...keys].map(s=>({C:'clear','=':'return','*':'shift+8','+':'shift+='})[s]??s);
}
class Actions {
 constructor({surface,doc,allowed,note,alive,guided=false,remember=false}){
   Object.assign(this,{surface,doc,allowed,note,alive,guided,remember});
   const {CuaHelperClient}=require(resources+'app/packages/core/dist/plugins/cua/helper-client.js');
   this.client=new CuaHelperClient({binPath:resources+'cua-helper',requestTimeoutMs:3000});
   this.count=0;this.frames=new Map();this.saved=false;this.written=false;this.seenSource=false;
 }
 async open(){
   await this.client.start();
   const {result:p}=await this.client.request('permissions');
   if(!p.post_events||!p.accessibility||!p.screen_recording)throw Error('Desktop helper permissions');
 }
 check(){
   if(!this.alive()||this.signal?.aborted)throw Error('cancelled');
   const stat=fs.lstatSync(this.doc);
   if(!stat.isFile()||stat.nlink!==1||stat.size>1024)throw Error('fixture changed');
 }
 async current(expected){
   this.check();
   const state=await this.surface.request('state');
   if(!this.allowed.includes(state.app)||(expected&&expected!==state.app))throw Error('unexpected front');
   this.check();return state;
 }
 shown(frame){this.frames.set(frame.app,frame.captured)}
 async waitFrame(app,after){
   const until=performance.now()+2700;
   while((this.frames.get(app)??-1)<after){
     this.check();if(performance.now()>until)throw Error('window did not update');
     await delay(25);
   }
 }
 async focus(app,wait){
   if(!this.allowed.includes(app))return {ok:false,message:'超出本次允许范围'};
   await this.surface.request(app);
   const state=await this.current();
   const started=performance.now();
   if(state.app!==app){
     this.note('activation_requested',{app});
     await this.client.request('app.open',{name:app});
   }
   let r;
   do{
     this.check();
     r=await this.surface.request('state').catch(()=>null);
     if(r?.app===app)break;
     if(performance.now()-started>2700)throw Error('switch failed');
     await delay(40);
   }while(true);
   this.note('front_checked',{app});
   if(wait){
     await this.waitFrame(app,performance.now());
     await this.current(app);
     if(app!=='TextEdit')this.seenSource=true;
   }
   if(this.guided&&app==='Preview'){
     return {ok:true,app,message:'已切到预览，当前视频就是原图。若有表格，请先按原话核对左侧行号，水平对齐后只读同一行的目标列，避免串到相邻行。按用户要求格式化。如果要求写入文稿，直接调用 save_text 并传入最终文本，工具自动切回编辑器。请勿用口头承诺代替调用。'};
   }
   return {ok:true,app,message:'当前窗口已切换。请看最新画面，继续调用工具完成剩余要求。'};
 }
 async sendKey(app,keys){
   await this.current(app);
   await this.client.request('key.press',{keys});
   this.note('key',{app,keys});
 }
 async clearCalculator(){
   await this.current('Calculator');
   const {result:view}=await this.client.request('observe',{max_elements:80});
   if(view.app?.bundle_id!=='com.apple.calculator')throw Error('not calculator');
   const clear=view.elements.filter(e=>e.role==='AXButton'&&['清除','全部清除','Clear','All Clear'].includes(e.title));
   if(clear.length!==1||!/^e[0-9]+$/.test(clear[0].id))throw Error('ambiguous clear');
   await this.current('Calculator');
   await this.client.request('ui.press',{id:clear[0].id});
   this.note('key',{app:'Calculator',keys:'clear',button:clear[0].title});
   for(let i=0;i<10;i++){
     await delay(45);
     if((await this.current('Calculator')).display==='0'){
       this.note('cleared',{display:'0'});return;
     }
   }
   throw Error('clear not verified');
 }
 async compute(value,verifyStart){
   const keys=parseKeys(value);
   if(!keys)return {ok:false,message:'请传入实际计算器按键，若需清零用C，最后按=。'};
   if(!this.allowed.includes('Calculator')||(await this.current()).app!=='Calculator')return {ok:false,message:'请先切换到计算器'};
   const initial=await this.current('Calculator');
   if(verifyStart)verifyStart(initial);
   else this.note('initial_calculator',{display:initial.display});
   for(const key of keys){
     if(key==='clear')await this.clearCalculator();
     else await this.sendKey('Calculator',key);
     await delay(70);
   }
   await this.waitFrame('Calculator',performance.now()+120);
   const state=await this.current('Calculator');
   this.note('calculator_check',{display:state.display,expression:state.expression});
   this.computed=true;
   return {ok:true,message:'按键完毕。请从当前计算器画面读取结果，继续完成用户要求。'};
 }
 async save(text){
   if(this.written||this.saved)return {ok:false,message:'本轮已提交，不得重复写入'};
   if(!this.seenSource||!this.canWrite()||(this.allowed.includes('Calculator')&&!this.computed))
     return {ok:false,message:'请先完成用户要求的查看或计算操作，听完完整指令后再保存'};
   if(!/^[\p{L}\p{N} .,+×／/_—−-]{1,64}$/u.test(text))return {ok:false,message:'只允许短的单行纯文本'};
   await this.focus('TextEdit',!!this.waitForEditorFrame);
   const before=await this.current('TextEdit');
   if(before.text!=='TEST-START'||fs.readFileSync(this.doc,'utf8')!=='TEST-START')throw Error('not a fresh target');
   await this.sendKey('TextEdit','cmd+a');
   // AX may still be reporting the old selection during the return animation.
   // Recheck the same focused, unchanged fixture. Never retry a text insertion.
   for(let attempt=0;;attempt++){
     await delay(80);
     const selected=await this.current('TextEdit');
     if(selected.text!=='TEST-START'||fs.readFileSync(this.doc,'utf8')!=='TEST-START')
       throw Error('target changed before typing');
     if(selected.selectedAll)break;
     if(attempt>=9)throw Error('selection not confirmed');
     if(attempt===4)await this.sendKey('TextEdit','cmd+a');
   }
   this.written=true;
   await this.client.request('key.type',{text});this.note('typed',{text});
   // The RTC profile can verify the whole field and collapsed insertion
   // point instead of sleeping for 3 s. Keep the old benchmark reproducible.
   const after=performance.now();
   let stable=0;
   for(;;){
     await delay(100);
     const state=await this.current('TextEdit');
     if(this.verifyCaret){
       stable=editorReady(state,text)?stable+1:0;
       if(stable>=3){
         const disk=fs.readFileSync(this.doc,'utf8');
         if(disk!=='TEST-START'&&disk!==text)throw Error('target changed before save');
         this.note('editor_ready',{samples:stable,elapsed_ms:Math.round(performance.now()-after)});
         break;
       }
     }else if(state.text===text&&performance.now()-after>=3000)break;
     if(performance.now()-after>4800)throw Error('text not verified');
   }
   if(this.verifyCaret&&!editorReady(await this.current('TextEdit'),text))throw Error('editor changed before save');
   await this.sendKey('TextEdit','cmd+s');
   for(let i=0;i<45;i++){
     await delay(70);this.check();
     if(fs.readFileSync(this.doc,'utf8')===text){
       this.saved=true;this.note('save_verified',{text});return {ok:true,message:'输入内容已写盘，操作结束。'};
     }
   }
   throw Error('save unverified');
 }
 async call(name,args,signal){
   this.signal=signal;this.check();
   if(++this.count>10||this.saved)return {ok:false,message:'本轮任务已结束'};
   const def=schema.find(s=>s.name===name);
   const key=def?.parameters.required[0];
   if(this.remember&&name==='switch_app'){
     if(Object.keys(args).length!==2||typeof args.app!=='string'||typeof args.objective!=='string'||
        !args.objective.trim()||args.objective.length>220)return {ok:false,message:'请传入应用名和用户的任务目标。'};
     const result=await this.focus(normalizeApp(args.app),true);
     return {...result,objective:args.objective};
   }
   if(!key||Object.keys(args).length!==1||typeof args[key]!=='string'||args[key].length>96)
     return {ok:false,message:'参数不符合工具声明'};
   if(name==='switch_app')return this.focus(normalizeApp(args.app),true);
   if(name==='calculator_keys')return this.compute(args.keys);
   return this.save(args.text);
 }
 close(){return this.client.stop()}
}
module.exports={Actions,schema,definitions,parseKeys,normalizeApp,editorReady};
