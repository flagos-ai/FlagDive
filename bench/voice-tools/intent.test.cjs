'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {decide,Intent,Listener}=require('../../FlagDive/intent.cjs');
const {setTimeout:delay}=require('node:timers/promises');
test('direct command, allowed-app list, and second step',()=>{
 assert.equal(decide('请操作电脑，只用预览和文本编辑。切到预览，读取编号，再切回文本编辑'),'preview');
 assert.equal(decide('切换到计算器，清零'),'calculator');
 assert.equal(decide('先切到预览，再切到计算器'),'preview');
 assert.equal(decide('请切换至预览'),'preview');
});
test('no imperative or unsupported, ambiguous, negated or illustrative text',()=>{
 for(const s of ['预览、计算器','只用预览和文本编辑','请打开邮件','现在别切到预览','我想知道如何切到计算器',
  '如果切到预览会发生什么','请不要切到预览','请打开预览图片','切到预览或者计算器','切到预览模式',
  '请切到预览，等一下','请切到预览，先别看订单',
  '打开预览文件夹','请切到预览，哦不对','不要停止操作','不能取消任务','禁止切到预览','不要取消操作','不要打开预览'])assert.equal(decide(s),null,s);
});
test('explicit stop and late correction',()=>{
 for(const s of ['请停止操作','停止执行','取消任务','请操作电脑，切到预览，取消操作','切到预览，别动'])assert.equal(decide(s),'stop');
 assert.equal(decide('请操作电脑，切到预览。不对，改成切到计算器。'),'calculator');
});
function driver(){
 const log=[];
 const state=new Intent((e,d)=>log.push(e+(d.app?'.'+d.app:'')));
 return {log,push:(text,end,final=false)=>state.update({text,end,final})};
}
test('multiple revisions in the same decoder burst cannot start focus',()=>{
 const {log,push}=driver();
 push('切到预览',1000);push('切到预览',1000);push('切到预览我',1020);
 assert.deepEqual(log,['candidate.preview']);
 push('不要切到预览',1500);push('不要切到预览',1950);
 assert.deepEqual(log,['candidate.preview','withdraw.preview']);
});
test('explicit revision invalidates the first candidate, cancellation is terminal',()=>{
 const {log,push}=driver();
 push('切到预览',1000);push('切到预览读',1600);
 push('切到预览读订单不对',2100);push('切到预览读订单不对改成切到计算器',2700);
 push('切到预览读订单不对改成切到计算器清零',3300);push('停止操作',3700);
 push('切到预览',4200);push('切到预览',5200);
 assert.deepEqual(log,['candidate.preview','intent.preview','withdraw.preview','candidate.calculator',
  'intent.calculator','withdraw.calculator','voice_stop']);
});
test('finalized prefix survives subsequent volatile continuation',()=>{
 const {log,push}=driver();
 push('请操作电脑，只用计算器和文本编辑。',2000,true);
 push('切到计算器',3200);push('切到计算器清零',3600);push('切到计算器清零并计算',4200,true);
 assert.deepEqual(log,['candidate.calculator','intent.calculator']);
});
test('missing recognizer fails once without blocking duplex input or retaining audio',async()=>{
 const events=[];
 const local=new Listener(e=>events.push(e),'/nonexistent/FlagDive/LocalSpeech');
 for(let i=0;i<90;i++)local.input(Buffer.alloc(640));
 assert.equal(local.history.length,25);local.begin();
 await delay(180);
 local.begin();local.input(Buffer.alloc(640));local.close();
 assert.deepEqual(events,['intent_unavailable']);assert.equal(local.history.length,0);
});
