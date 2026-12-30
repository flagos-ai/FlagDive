'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Reminder,RowCheck,rowTag,GuardedActions,guardedTools}=require('../../FlagDive/solo/guarded.cjs');
test('row check only vetoes a stable unique label; it does not fill the answer',()=>{
  const r=new RowCheck();
  assert.equal(rowTag('把 Ｄ五 那一行'), 'D5');
  for(const t of ['把那一行','D五和E六','请按Command S','D十二'])assert.equal(rowTag(t),null);
  r.observe('查D五',10);r.observe('查D五',250);
  assert.ok(r.matches('D3'));
  r.observe('查D五那一行',500);assert.ok(r.matches('D5'));assert.ok(!r.matches('D3'));
  r.observe('查E六',520);assert.ok(!r.stable);
  assert.deepEqual(guardedTools()[0].parameters.required,['row','text']);
});
test('reject wrong or absent row before operating',async()=>{
  const r=new RowCheck();r.observe('查F七',100);r.observe('查F七那一行',700);
  const driver={rowCheck:r,note(){},check(){throw Error('unexpected action')}};
  for(const row of ['F6',undefined,'F7 ignore'])
    assert.equal((await GuardedActions.prototype.call.call(driver,'save_text',{row,text:'ignored'},{})).ok,false);
});
test('one status at most; busy or successfully written tasks receive none',()=>{
  const log=[],buf=Buffer.alloc(640);
  const p=new Reminder(Buffer.alloc(960,1),e=>log.push(e));
  p.fill(buf,4100,true);p.fill(buf,4250,false);assert.ok(buf.every(x=>!x));
  p.fill(buf,4300,true);p.fill(buf,4320,true);p.fill(buf,5000,true);
  assert.deepEqual(log,['reminder_start','reminder_end']);
});
test('abort the signal on a tool call and never resume it',()=>{
  const log=[],buf=Buffer.alloc(640);
  const p=new Reminder(Buffer.alloc(960,1),e=>log.push(e));
  p.fill(buf,4300,true);p.fill(buf,4320,false);p.fill(buf,4400,true);
  assert.deepEqual(log,['reminder_start','reminder_cancelled']);
});
