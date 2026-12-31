'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {tools,command,receipt}=require('../FlagDive/plugins/computer/x11.cjs');
const {runPixels,lowLevel}=require('../FlagDive/plugins/computer/pixels.cjs');

test('X11 input has no semantic, clipboard, delegation or application shortcuts',()=>{
  assert.deepEqual(tools().map(t=>t.name),['click','switch_app','type','key','finish']);
  assert.doesNotMatch(JSON.stringify(tools()),/杭州|城市|浏览器|\.txt|AX|DOM|clipboard|select|delegate|enum/);
  assert.deepEqual(command('click',{x:0,y:1000,other:true}),{action:'click',x:0,y:1000});
  assert.deepEqual(command('switch_app',{}),{action:'key',key:'alt+tab'});
  for(const key of ['ctrl+s','ctrl+a','ctrl+z','backspace'])
    assert.equal(command('key',{key}).key,key);
  for(const key of ['ctrl+v','ctrl+l','ctrl+alt+t','cmd+s','alt+f2','enter'])
    assert.throws(()=>command('key',{key}));
  assert.throws(()=>lowLevel('key',{key:'ctrl+s'}));
  for(const x of [1001,NaN,0.25,true,'32',-1])assert.throws(()=>command('click',{x,y:33}));
  for(const text of ['','aa\nbb','\x00','a'.repeat(65),'$(test)'])assert.throws(()=>command('type',{text}));
  assert.deepEqual(command('type',{text:'0123'}),{action:'type',text:'0123'});
  assert.deepEqual(Object.keys(receipt('click',false)).sort(),['action','posted','request','window_changed']);
  assert.equal(receipt('key',false,true).posted,false);
});

test('X11 rejects auxiliary routes before connecting',async()=>{
  for(const option of [{observe:()=>{}},{recover:true},{interruption:{}},{scoped:{}},{cuePCM:Buffer.from('x')}]){
    await assert.rejects(runPixels({x11:{executable:'/unused'},...option}),/video-only/);
  }
});
