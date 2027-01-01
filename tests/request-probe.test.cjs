'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {plan,probe}=require('../benchmarks/request-probe.cjs');

test('request controls receive both treatments and alternate first arm',()=>{
  const jobs=plan();
  for(let i=0;i<jobs.length;i+=2){
    const [a,b]=jobs.slice(i,i+2);
    assert.deepEqual({...a,labeled:!a.labeled},b);
    assert.equal(a.labeled,Boolean((i/2)%2));
  }
  for(const passive of [false,true]){
    const first=jobs.filter((r,i)=>i%2===0&&r.passive===passive);
    assert.ok(first.length>=2);
    assert.equal(first.filter(x=>x.labeled).length,first.length/2);
  }
});

test('interface control holds user input fixed and counterbalances order within each stratum',()=>{
  const jobs=plan(true);
  for(let i=0;i<jobs.length;i+=4){
    const block=jobs.slice(i,i+4);
    assert.equal(new Set(block.map(r=>r.text)).size,1);
    assert.deepEqual(block.map(r=>r.arm).sort(),[0,1,2,3]);
    assert.ok(block.every(r=>!r.labeled));
  }
  for(let index=0;index<4;index++)for(const passive of [true,false]){
    const column=jobs.filter((r,i)=>i%4===index&&r.passive===passive);
    for(const arm of [0,1,2,3])assert.equal(column.filter(x=>x.arm===arm).length,column.length/4);
  }
});

test('malformed proposals remain unposted and are not guessed from the screen',async()=>{
  const task=plan(true)[0];
  const result=await probe('frame',task,(input,note,_cancel,_transport,_slices,_policy,opts)=>{
    assert.deepEqual(opts,{splitPointer:false,slotGuidance:false});
    return {connect(){},snapshot(){
      note('tool_call');
      return {name:'pointer',id:'example',args:{point:'1,2'}};
    },reply(id,result){
      assert.equal(result.posted,false);
      note('tool.applied');
    },finish(){return {errors:0}}};
  });
  assert.equal(result.kind,'INVALID');
  assert.equal(result.shape,'missing_kind');
  assert.ok(!JSON.stringify(result).includes('1,2'));
});

test('dry probe appends no cues to individual tasks and never logs key content',async()=>{
  const jobs=plan();
  for(const job of [jobs[0],jobs[1],jobs[4]]){
    let n=0,stopped=false;
    const result=await probe('frame',job,(input,note,cancel,_transport,slices,policy)=>{
      assert.equal(input,(job.labeled?'User request (complete, provided by text):\n':'')+job.text);
      assert.equal(slices,4);
      assert.equal(policy,'bound');
      cancel.signal.addEventListener('abort',()=>{stopped=true});
      return {connect(){},snapshot(image){
        assert.equal(image,'frame');
        if(++n!==2||job.passive)return;
        note('tool_call');
        return {name:'key',args:{key:'ctrl+g'},id:'only'};
      },reply(id,value){
        assert.equal(id,'only');
        assert.deepEqual(value,{posted:false,status:'dry_run'});
        note('tool.applied');
      },finish(){return {errors:0}}};
    });
    assert.ok(stopped);
    assert.equal(n,job.passive?3:2);
    assert.equal(result.kind,job.passive?null:'HOTKEY');
    assert.equal(result.first,job.passive?null:2);
    assert.ok(!JSON.stringify(result).includes('ctrl+g'));
  }
});
