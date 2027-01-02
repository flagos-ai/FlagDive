'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {UnitFence}=require('./unit-fence.cjs');
const action={id:'b',name:'type',args:{revise_at:2,line:3,text:'new'}};
const arrive={revision:2,unit:25,at:25520,now:5100};
const edge={index:25,unit_id:'unit_25',start_ms:25000};
const current={revision:2,at:25520,ready:true,now:5290};
function setup(){
  const f=new UnitFence(()=>{});
  f.issued('a',2,25520);
  f.applied('a','unit_25');
  return f;
}
test('a revision-bound inline call can wait for the exact open unit only once',()=>{
  const f=setup();
  assert(f.wait(action,arrive));
  assert(!f.wait(action,arrive));
  assert.deepEqual(f.finish(edge,current),{ok:true,call:action});
  assert(!f.finish(edge,current));
  assert(!f.wait(action,arrive));
});
test('missing or unbound results cannot create a pending slot',()=>{
  const f=new UnitFence(()=>{});
  assert(!f.wait(action,arrive));
  f.issued('a',2,25520);
  f.applied('other','unit_25');
  assert(!f.wait(action,arrive));
  for(const patch of [{revision:1},{at:25519},{unit:24},{unit:26}])
    assert(!setup().wait(action,{...arrive,...patch}));
  assert(!setup().wait({...action,args:{revise_at:1}},arrive));
});
test('stop, onset, expired ticket, media drift and expired unit destroy a pending edit',()=>{
  const f=setup();
  f.wait(action,arrive);
  assert.equal(f.retire().ok,false);
  assert(!f.finish(edge,current));
  for(const patch of [{revision:3},{at:25521},{ready:false},{now:6351}]){
    const u=setup();
    u.wait(action,arrive);
    assert(!u.finish(edge,{...current,...patch}).ok);
    assert(!u.finish(edge,current));
  }
  for(const patch of [{index:26},{unit_id:'unit_24'},{start_ms:26000}]){
    const u=setup();
    u.wait(action,arrive);
    assert(!u.finish({...edge,...patch},current).ok);
  }
});
