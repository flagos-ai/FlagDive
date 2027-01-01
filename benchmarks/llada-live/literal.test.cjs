'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {check,screen}=require('./literal-audit.cjs');
const {fixtures}=require('./fixtures.cjs');
const {expected}=require('./duet-score.cjs');
const {plan,model}=require('./venus-channel.cjs');
const {scoped,indexedSource}=require('./row-scope.cjs');
test('the source index retains original duplicates and never projects the patch',()=>{
  const original='请填写，依次是灯、山、山、海。';
  const before=indexedSource(original);
  assert.deepEqual(before.map(x=>x.position),[1,2,3,4]);
  assert.deepEqual(before.map(x=>x.value),['灯','山','山','海']);
  assert.equal(indexedSource('按描述完成操作'),undefined);
  assert.equal(indexedSource('依次是江、山，依次是松、林。'),undefined);
  const {resumeTask}=require('./rows.cjs');
  for(const update of ['将第一行改为海','将第二行改为河']){
    const input=resumeTask([original],update,['光'],true,true,true);
    assert(input.includes(JSON.stringify(before)));
    assert.equal(input.split(update).length,2);
  }
});
test('a shifted continuation can be re-observed once, with no Pi submission for the rejected ID',async()=>{
  for(const behavior of ['correct','wrong','cancel']){
    const abort=new AbortController();
    let frame=0;
    const saved=[],ids=[],retries=[];
    const dispatch=scoped(async(call,check,before)=>{
      ids.push(call.id);
      if(call.name==='finish')return {status:'observed'};
      before(call.args);
      saved[call.args.line-1]=call.args.text;
      return {status:'saved'};
    },{line:1,text:'山'},'依次是江、山、河。',()=>saved.slice(),true);
    const calls=[{line:1,text:'山'},{line:2,text:'河'},
      {line:2,text:behavior==='wrong'?'河':'山'},{line:3,text:'河'},{}];
    const attempt=plan({goal:'lab',tools:[{name:'type'},{name:'finish'}],serial:true,
      signal:abort.signal,current:()=>true,frame:async after=>{
        if(after!==undefined){
          assert.equal(frame,after);
          if(behavior==='cancel')abort.abort();
        }
        return {png:'screen',frame:++frame};
      },
      acceptFirst:dispatch.accepts,acceptNext:dispatch.accepts,dispatch,
      emit:(e,d)=>{if(e==='retry')retries.push(d.status)},
      ask:async prompt=>{
        const args=calls[frame-1];
        if(frame===3)assert(!prompt.messages[0].content.includes('山'));
        return {model,choices:[{finish_reason:'tool_calls',message:{tool_calls:[{
          id:String(frame),type:'function',function:{name:args.line?'type':'finish',arguments:JSON.stringify(args)}
        }]}}]};
      }});
    if(behavior==='correct'){
      await attempt;
      assert.deepEqual(saved,['山','山','河']);
      assert.deepEqual(ids,['1','3','4','5']);
    }else{
      await assert.rejects(attempt);
      assert.deepEqual(ids,['1']);
      assert.deepEqual(saved,['山']);
    }
    assert.deepEqual(retries,behavior==='cancel'?[]:['scope']);
  }
});
test('literal coverage requires all items in order and a closed handoff',()=>{
  const f=fixtures[0];
  const p={key:0,goal:f.turns[0].text,ticks:32,status:'closed',handoffs:1,errors:0};
  assert(check(p,f).literal);
  for(const diff of [{ticks:2},{status:'early'},{errors:1},{handoffs:2},
      {goal:f.judge.rows.map(x=>x[0]).join('、')},{goal:f.judge.rows.slice().reverse().join('、')}]){
    assert(!check({...p,...diff},f).literal);
  }
  assert.throws(()=>screen([p]));
});
test('quotation of a lookup item and omission of an output restriction are distinct',()=>{
  const f=fixtures.find(x=>x.task==='transfer');
  const term=f.turns[0].text.split('，')[1].split('对应')[0];
  const goal=f.turns[0].text.replace(term,'“'+term+'”');
  const p={key:0,goal,status:'closed',handoffs:1,errors:0,ticks:32};
  assert(check(p,f).literal&&check(p,f).exclusive);
  const omission=check({...p,goal:goal.replace('只要编号','')},f);
  assert(omission.literal&&!omission.exclusive);
});
test('a pause within an instruction does not truncate full-clip measurement',()=>{
  const {cases,transfer}=require('./literal-input.cjs');
  assert.equal(transfer.length,5);
  assert(transfer.every(r=>r.quiet>=19));
  assert.equal(transfer.filter(r=>cases.find(c=>c.sha===r.sha).quiet<r.quiet).length,2);
});
test('alternate openings use the paired recording and replace a distinct third item',()=>{
  for(let i=1;i<=5;i++){
    const f=expected(i,false,true);
    assert.equal(f.task,'interrupt');
    assert.equal(f.turns[1].file,'revise-0'+(6-i)+'/02.wav');
    assert.notEqual(f.stages[2][2],f.stages[3][2]);
    assert.deepEqual(f.stages[4],f.judge.rows);
  }
});
