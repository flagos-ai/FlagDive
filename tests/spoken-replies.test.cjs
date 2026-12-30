'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {SpokenReplies}=require('../FlagDive/solo/spoken-replies.cjs');
function session(){
  const notes=[],played=[];
  const guard=new SpokenReplies((type,data)=>notes.push({type,...data}));
  const event=(suffix,fields={},id='a')=>guard.receive({type:'response.output_audio'+suffix,item_id:id,...fields});
  const text=(delta,id)=>event('_transcript.delta',{delta},id);
  const sound=(id,byte=1)=>event('.delta',{delta:Buffer.alloc(1920,byte).toString('base64')},id);
  const finish=(transcript,id)=>{event('.done',{},id);event('_transcript.done',{transcript},id)};
  const pump=()=>guard.pump(value=>played.push(Buffer.from(value,'base64')));
  return {text,sound,finish,guard,pump,notes,played};
}
test('technical details split across transcript chunks release no audio',()=>{
  for(const tail of ['竖 线分隔内容','replace_text','edit Keynote','Add Slide','focus','read back','request plan',
    'type','switch app','<function','JSON','参 数不对','请重新调用','更换字段']){
    const f=session();
    f.text('好的，这就修改'+tail[0]);f.sound();f.pump();
    f.text(tail.slice(1));f.finish('好的，这就修改'+tail);
    f.pump();
    assert.equal(f.played.length,0);
    assert.equal(f.notes.at(-1).reason,'internal');
  }
});
test('normal acknowledgements keep the model PCM unchanged and are paced, even with interleaved items',()=>{
  const f=session();
  f.text('好的。');f.sound();f.text('工具','b');f.sound('b',9);f.finish('工具','b');f.pump();
  assert.equal(f.played.length,0);
  f.finish('好的。');f.pump();
  assert.deepEqual(f.played,[Buffer.alloc(960,1)]);
  f.pump();f.pump();
  assert.deepEqual(Buffer.concat(f.played),Buffer.alloc(1920,1));
});
test('claims of success wait for verification without suppressing intent',()=>{
  for(const msg of ['导出了。','文稿创建完成。','文件保存好了。','修改成功。']){
    const f=session();
    f.text(msg);f.sound();f.finish(msg);f.pump();
    assert.equal(f.played.length,0);
    assert.equal(f.notes.at(-1).reason,'premature');
  }
  const f=session();
  f.text('我来继续完成。');f.sound();f.finish('我来继续完成。');f.pump();
  assert.equal(f.played.length,1);
});
test('a completed partial transcript or unmatched audio ID cannot speak',()=>{
  const f=session();
  f.text('好的。');f.sound('b');f.finish('好的。');f.finish('好的。','b');
  f.sound('c');f.text('好的','c');f.finish('好的。','c');
  f.pump();assert.equal(f.played.length,0);
});
test('retirement drops buffered PCM, failed attempts are muted, completion requires verification',()=>{
  const f=session();
  f.text('已完成导出。');f.sound();f.finish('已完成导出。');
  f.guard.retry();
  f.text('我再试一下。');f.sound();f.finish('我再试一下。');
  f.pump();
  assert.deepEqual(f.notes.map(n=>n.reason),['premature','retry']);
  f.guard.confirm();
  f.text('已完成导出。');f.sound();f.finish('已完成导出。');
  f.pump();f.guard.clear();f.pump();
  assert.equal(f.played.length,1);
});
