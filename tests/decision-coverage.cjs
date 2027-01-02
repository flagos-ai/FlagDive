'use strict';
// Replay controller events only. Do not export raw frames, commands or text.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {DecisionFrames}=require('../FlagDive/plugins/computer/live-input.cjs');

function audit(files){
  const stats={attempts:0,posted:0,unbound:0,newer:0,different:0,contacts:0,contact_delta:0,over600:0};
  const ages=[];
  for(const file of files){
    const captures=new Map(),sources=new Map(),calls=new Map(),requests=new Map(),views=new DecisionFrames();
    const clock={units:0,accepted:0};
    let latest,solo;
    for(const line of fs.readFileSync(file,'utf8').trim().split('\n')){
      const e=JSON.parse(line);
      if(e.type==='trial'){
        assert.equal(clock.stack,undefined);
        clock.stack=e.hz*e.unit_ms/1000;
        assert.ok(Number.isSafeInteger(clock.stack)&&clock.stack>0);
        solo=e.track==='solo';
      }
      if(e.type==='capture'){
        assert.ok(Number.isSafeInteger(e.serial)&&e.stamp);
        captures.set(e.id,e);
        sources.set(e.serial,e);
      }
      if(e.type==='frame'&&!e.retired&&e.app!=='Mask'){
        latest=captures.get(e.capture_id);
        views.observe(latest,e.index);
      }
      if(e.type==='rtc.gap'||e.type==='rtc.backpressure'||
          (e.type==='wire'&&e.kind==='response.done'&&e.status==='cancelled'))views.reset();
      if(e.type==='image.accepted')assert.equal(e.index,clock.accepted++);
      if(e.type==='unit.done')assert.equal(e.index,clock.units++);
      if(e.type==='tool_call'){
        assert.ok(!calls.has(e.id));
        calls.set(e.id,{basis:views.bind(clock,latest),ms:e.ms});
      }
      if(e.type==='input.request'){
        assert.ok(calls.has(e.id)&&!requests.has(e.id));
        if(e.decision)assert.deepEqual(e.decision,calls.get(e.id).basis);
        requests.set(e.id,e);
      }
      if(e.type!=='input.posted')continue;
      const request=requests.get(e.id);
      assert.ok(request&&requests.delete(e.id));
      if(request.action==='release')continue;
      stats.posted++;
      const {basis,ms}=calls.get(e.id);
      if(!basis){stats.unbound++;continue}
      const model=sources.get(basis.serial),admission=sources.get(request.observed);
      assert.ok(model&&admission&&basis.serial<=admission.serial&&ms>=model.ms);
      ages.push(ms-model.ms);
      if(ms-model.ms>=600)stats.over600++;
      if(admission.serial>basis.serial)stats.newer++;
      const changed=model.stamp!==admission.stamp;
      if(changed)stats.different++;
      if(request.action==='drag'||(request.action==='hold'&&request.at)||(request.action==='click'&&solo)){
        stats.contacts++;
        if(changed)stats.contact_delta++;
      }
    }
    assert.ok(clock.stack);
    stats.attempts++;
  }
  ages.sort((a,b)=>a-b);
  const median=(ages[Math.floor((ages.length-1)/2)]+ages[Math.floor(ages.length/2)])/2;
  return {...stats,p50_ms:ages.length?median:null,p95_ms:ages[Math.ceil(.95*ages.length)-1]??null};
}

if(require.main===module){
  const files=process.argv.slice(2);
  assert.ok(files.length);
  console.log(JSON.stringify(audit(files)));
}
module.exports={audit};
