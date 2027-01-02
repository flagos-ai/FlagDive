'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {digest}=require('./phase-route.cjs');
const {compare}=require('./brief-audit.cjs');
test('closed labels are paired across policies, never across incompatible tasks',()=>{
  const rows=['interrupt','pause','silence','resume'].map(task=>({goal:'x',digest:digest('x'),task}));
  const first={id:'a',hash:digest('x'),changeFirst:true,repair:false,intent:'hold'};
  const second={...first,id:'b',repair:true,first:{id:'c'},intent:'mute'};
  const out=compare(rows,[first,second]);
  assert.deepEqual(out.map(x=>x.repair_strict),[true,false,false,null]);
  assert.deepEqual(out.map(x=>x.repair_wrong),[false,true,true,false]);
  assert.deepEqual(out.map(x=>x.reviewed),[true,true,true,false]);
  assert(!out.some(r=>'goal' in r||'first' in r));
  for(const invalid of [[first],[second,first],[first,{...second,id:'a'}],
      [first,{...second,first:{id:'b'}}],[first,{...second,hash:digest('y')}]]){
    assert.throws(()=>compare(rows,invalid));
  }
});
