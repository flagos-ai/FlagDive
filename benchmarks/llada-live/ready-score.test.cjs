'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {sequence}=require('./ready-score.cjs');

test('readiness needs guarded paste, modified title, guarded save, disk and clean title in order',()=>{
  const fixed={paste_submit:1,paste_return:2,save_submit:4,save_return:5,disk_seen:6};
  const ready={...fixed,modified:3,clean:6};
  assert(sequence(fixed,false)&&sequence(ready,true));
  assert(!sequence(ready,false)&&!sequence(fixed,true));
  for(const faulty of [{save_denied:5},{clean:5},{modified:6},{paste_return:null},{disk_seen:4}]){
    assert(!sequence({...ready,...faulty},true));
  }
});
