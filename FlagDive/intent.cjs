'use strict';
// Advisory only. A local hypothesis may identify an already-open source
// application. It can never supply the text of a Desktop task.
const {spawn}=require('node:child_process');
const path=require('node:path');
const {createInterface}=require('node:readline');

function decide(raw) {
 const text=raw.normalize('NFKC').replace(/[\s，,。.!！、：:]/gu,'');
 if(text.length>420)return null;
 if(/[“”"「」?？]|如果|要是|例如|比如|这句话|怎么|能否|可以吗|(?:不能|不要|不用|别|不必|无需|不许)(?:再|去)?(?:取消|停止|停下)/.test(text))return null;
 if(/^(?:请|帮我|先|马上|立即|现在|快|给我)*(?:取消|停止|停下|别动|算了|不要操作|不要执行)$/.test(text)||
    /取消(?:操作|任务|执行)|停止(?:操作|执行|任务)|不要再?操作|先别操作|算了不[做要]|别动$|停下$/.test(text))return 'stop';
 // Don't infer a switch from a list of allowed apps, a quotation, an example
 // or an uncertain question. Never follow a second step such as 切回….
 if(/不要切|别切|不用切|禁止|不许|不要打开|别打开|先别|暂时不|等等|等一下|先等|等我|先不|不用了|算了|取消|停止/.test(text))return null;
 const parts=text.split(/不对|说错了|改成|改为|改用|换成/);
 const tail=parts.at(-1);
 const direct=/^(?:请|帮我|先|现在|直接|麻烦|一下)*(?:切换?到|打开|切换至)(预览|计算器)/;
 const explicit=/^(?:请|帮我|麻烦|现在)*操作电脑(?:只用|支用|之用|使用|只使用|仅用|仅使用)?(?:预览|计算器|文本编辑|和|与|及|先|再|然后|接下来|请)*(?:切换?到|切换至|打开)(预览|计算器)/;
 const m=tail.match(direct)||tail.match(explicit);
 if(!m)return null;
 if(parts.length>1&&!/^(?:请|帮我|麻烦|现在|先)*(?:操作电脑|切换?到|切换至|打开)/.test(text))return null;
 if(/^(?:图|模式|页面|链接|文件|功能|菜单|按钮|器|或|还是|窗口中的)/.test(tail.slice(m[0].length)))return null;
 return m[1]==='预览'?'preview':'calculator';
}

class Intent {
 constructor(emit){this.emit=emit;this.committed=''}
 update(segment){
   if(this.stopped||!Number.isFinite(segment.end)||typeof segment.text!=='string')return;
   const text=this.committed+segment.text;
   if(segment.final)this.committed=text.slice(0,512);
   const app=decide(text);
   if(this.app&&this.app!==app)this.emit('withdraw',{app:this.app});
   if(app==='stop'){this.stopped=true;this.app=null;this.emit('voice_stop',{});return}
   if(!app){this.app=null;return}
   if(app!==this.app){
     this.app=app;this.since=segment.end;this.stable=false;
     this.emit('candidate',{app});
   }else if(!this.stable && segment.end-this.since>=350){
     // Distinct audio progress is required. Several volatile hypotheses may
     // be delivered within a single millisecond for the same input chunk.
     this.stable=true;this.emit('intent',{app});
   }
 }
}

// Feed only a rolling pre-roll and this turn's PCM into a disposable local
// recognizer. Separate processes fence revisions from previous turns. Never
// wait for the recognizer on the microphone / duplex path.
class Listener {
 constructor(emit, executable=path.resolve(__dirname,'../MacOS/LocalSpeech'),onHypothesis){
   this.emit=emit;this.executable=executable;this.history=[];this.onHypothesis=onHypothesis;
 }
 input(frame){
   if(this.disabled)return;
   this.history.push(frame);if(this.history.length>25)this.history.shift();
   if(this.proc&&!this.finishing)this.write(frame);
 }
 write(frame){
   if(!this.proc.stdin.writable||this.proc.stdin.writableLength>=32000)return this.fail();
   this.sent+=20;this.proc.stdin.write(frame);
 }
 begin(){
   this.end();if(this.disabled)return;
   const child=this.proc=spawn(this.executable,[],{stdio:['pipe','pipe','ignore']});
   this.finishing=false;
   const state=new Intent((event,fields)=>{
     if(!this.finishing||event==='voice_stop'||event==='withdraw')this.emit(event,fields);
   });
   const failed=()=>{if(this.proc===child)this.fail()};
   child.once('error',failed);
   child.once('close',code=>{
     if(this.proc!==child)return;
     if(this.finishing&&code===0){clearTimeout(this.timer);this.proc=null}
     else failed();
   });
   child.stdin.on('error',failed);child.stdout.on('error',failed);
   this.sent=0;
   this.timer=setTimeout(failed,5000);
   createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
     if(this.proc!==child)return;
     let m;try{m=JSON.parse(line)}catch{return failed()}
     if(m.event==='ready'){clearTimeout(this.timer);return}
     if(m.event!=='segment')return failed();
     if(this.sent-m.end>1500)return failed();
     if(this.onHypothesis&&typeof m.text==='string'&&Number.isFinite(m.end))
       this.onHypothesis(state.committed+m.text,m.end,m.final===true);
     state.update(m);
   });
   for(const b of this.history){if(!this.proc)break;this.write(b)}
   this.history=[];
 }
 fail(){
   this.disabled=true;this.end();this.emit('intent_unavailable',{});
 }
 // A short "stop" may be recognized only when the last audio is finalized.
 // Never start a new speculative switch from these late results.
 finish(){
   if(!this.proc||this.finishing)return;
   this.finishing=true;this.history=[];
   clearTimeout(this.timer);this.timer=setTimeout(()=>this.end(),1600);
   this.proc.stdin.end();
 }
 end(){
   clearTimeout(this.timer);
   const p=this.proc;this.proc=null;
   if(p){
     p.stdin.destroy();
     if(Number.isInteger(p.pid)&&p.pid>0&&p.exitCode==null&&p.signalCode==null)p.kill();
     this.history=[];
   }
 }
 close(){this.end();this.history=[];this.disabled=true}
}
module.exports={decide,Intent,Listener};
