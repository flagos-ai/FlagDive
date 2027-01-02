'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {matrix}=require('./phase-input.cjs');
const {pair,prompts,score}=require('./phase-audit.cjs');
const {alignedEndpoint}=require('./split-score.cjs');
const {digest}=require('./phase-route.cjs');

test('matched phases bind each original source and one silence per unique endpoint/profile',()=>{
  const inputs=matrix(require('./lane-input.json'));
  assert.equal(inputs.length,120);
  const results=[],seen=new Set();
  for(const item of inputs){
    assert.equal(item.offset,item.key%4*1600);
    for(const profile of ['query','plain']){
      const row={key:item.key,profile,muted:false,status:'missing'};
      results.push(row);
      if(!seen.has(profile+item.quiet)){
        seen.add(profile+item.quiet);
        results.push({...row,muted:true});
      }
    }
  }
  const rows=pair(results);
  assert.equal(rows.length,260);
  assert.deepEqual(prompts(rows),[]);
  assert.throws(()=>pair(results.slice(1)));
  assert.throws(()=>pair([...results,results[0]]));
  assert.throws(()=>pair([{...results[0],status:'closed'},...results.slice(1)]));
});
test('shared route replies have distinct outcome labels and never leak paused-state examples',()=>{
  const rows=['backchannel','interrupt','pause','resume'].map(task=>({task,goal:'x'}));
  assert.deepEqual(prompts(rows),['x']);
  const reply={id:'job',hash:digest('x'),intent:'ack'};
  const out=score(rows,[reply]);
  assert.deepEqual(out.map(x=>x.strict),[true,false,false,null]);
  assert.deepEqual(out.map(x=>x.wrongGrant),[false,true,true,false]);
  assert.throws(()=>score(rows,[{...reply,hash:'x'}]));
  assert.throws(()=>score(rows,[]));
  assert.throws(()=>score(rows,[reply],true));
  assert.throws(()=>score(rows,[{...reply,changeFirst:true}]));
});
test('judge derives delayed coverage from original sample and sequence',()=>{
  for(let offset=-320;offset<=6080;offset+=320)for(let tick=0;tick<20;tick++){
    const onset=800+offset/16,held={seq:2,offset,onset},gate={floor:2,onset};
    const due=4+(tick*320<offset?0:Number(offset>0||offset<0&&tick===19));
    const quiet={offset:tick*320,source:4,seq:due};
    assert(alignedEndpoint(held,quiet,gate));
    assert(!alignedEndpoint(held,{...quiet,seq:due-1},gate));
    assert(!alignedEndpoint({...held,onset:onset-20},quiet,gate));
  }
});
