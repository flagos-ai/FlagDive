'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {verify}=require('./route-proof.cjs');
const {interpret}=require('./turn-policy.cjs');
const {model}=require('./venus-channel.cjs');

test('quotes must bind to separate, supported intents',()=>{
  const ok={intent:'mute',voice:'别讲解',work:'接着操作'};
  assert.equal(verify('别讲解，接着操作',ok),'mute');
  for(const text of ['接着操作','别讲解','别讲解，等我同意再接着操作','“别讲解，接着操作”','别讲解，取消接着操作']){
    assert.equal(verify(text,ok),'hold');
  }
  assert.equal(verify('不要停下播报，继续写',{intent:'mute',voice:'停下播报',work:'继续写'}),'hold');
  assert.equal(verify('继续写',{intent:'mute',voice:'静音',work:'继续写'}),'hold');
  assert.throws(()=>verify('a',{intent:'mute'}),/evidence/);
});
test('the model route must not turn a work instruction into assent',async()=>{
  for(const [goal,expected] of [['知道了','ack'],['好的，等待我回复','hold'],['继续处理','hold'],['不要执行','hold']]){
    const ask=async p=>{
      assert.deepEqual(p.tools.map(t=>t.function.name),['route']);
      assert.deepEqual(p.tools[0].function.parameters.required,['intent','voice','work']);
      return {model,choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'id',type:'function',
        function:{name:'route',arguments:JSON.stringify({intent:'ack',voice:goal,work:''})}}]}}]};
    };
    const r=await interpret({goal,overlap:true,signal:new AbortController().signal,proof:true,ask});
    assert.equal(r.intent,expected);
  }
});
test('a work-only order stays silent and cannot override a cancellation, condition or change',()=>{
  const work='继续执行任务';
  const proof={intent:'carry',voice:'',work};
  assert.equal(verify(work,proof,true),'carry');
  assert.throws(()=>verify(work,proof));
  for(const prefix of ['别','是否','如果没问题再','暂缓，之后再','改一下标题再','取消，不要','先关闭应用再','发送文档再']){
    assert.equal(verify(prefix+work,proof,true),'hold');
  }
  assert.equal(verify(work,{...proof,voice:'继续'},true),'hold');
});

test('a status echo, quotation or audio operation cannot retire a desktop task',()=>{
  const args={intent:'cancel',voice:'',work:''};
  for(const text of ['请在任务进行中插话，执行已冻结','好','先等一下','不要取消','取消静音',
     '取消任务吗？','取消当前任务？','把“取消”写进去','取消循环播放','取消任务，如果来得及']){
    assert.equal(verify(text,args,true),'hold');
  }
  for(const text of ['取消','终止任务。','请取消剩余操作','取消当前任务，已写的保留，不再继续']){
    assert.equal(verify(text,args,true),'cancel');
    assert.equal(verify(text,{...args,intent:'hold'},true),'hold');
  }
});
test('only one scoped, current, fully quoted repair can restore a muted task',async()=>{
  for(const kind of ['valid','carry','partial','dup','cancel','abort','unchecked','conflict','negative']){
    const c=new AbortController();
    let calls=0;
    const goal=kind==='conflict'?'先别讲，继续工作，然后发送':kind==='negative'?'别讲，不用继续工作':'先别讲，继续工作';
    const ask=async p=>{
      assert.equal(p.messages[1].content,JSON.stringify({paused:false,delegation:goal}));
      calls++;
      if(kind==='abort'&&calls===2)c.abort();
      const args=calls===1?{intent:kind==='cancel'?'cancel':'carry',voice:'',work:'继续工作'}:
        {intent:kind==='carry'?'carry':'mute',voice:kind==='partial'?'别讲':'先别讲',work:'继续工作'};
      return {model,choices:[{finish_reason:'tool_calls',message:{tool_calls:[
        {id:kind==='dup'?'dup':String(calls),type:'function',function:{name:'route',arguments:JSON.stringify(args)}}
      ]}}]};
    };
    const job=interpret({goal,ask,paused:false,overlap:true,proof:true,amend:true,axes:true,
      signal:c.signal,repair:kind!=='unchecked'});
    if(['abort','dup'].includes(kind))await assert.rejects(job);
    else assert.equal((await job).intent,kind==='valid'?'mute':'hold');
    assert.equal(calls,['cancel','unchecked','conflict','negative'].includes(kind)?1:2);
  }
});
