'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {table,pairedView}=require('../FlagDive/plugins/computer/paired-view.cjs');

test('aligned observations retain both groups, both values and explicit corrections in either order',()=>{
  const a=table('Item,Stock\n10,5\n2,7\n9,8\nCorrection: 9,6');
  const b=table('Item\tCount\r\n2\t6\r\n9\t8\r\n10\t3\r\n更正：10\t5');
  const p=pairedView(a,b);
  assert.equal(p.text,'Item | Stock | Count\n相同 1 行\n10 | 5 | 5\n不同 2 行\n2 | 7 | 6\n9 | 6 | 8');
  assert.equal(p.rows,3);
  assert.equal(p.updated,2);
  assert.match(pairedView(b,a).text,/2 \| 6 \| 7/);
});

test('preserve exact decimal strings, including precision beyond a double',()=>{
  const a=table('ID,A\n1,-0.00\n2,1.000000000000000001\n3,-2.10');
  const b=table('ID,B\n1,0\n2,1.000000000000000002\n3,-2.1');
  assert.match(pairedView(a,b).text,/相同 2 行\n1 \| -0.00 \| 0\n3 \| -2.10 \| -2.1\n不同 1 行/);
});

test('suppress ambiguous, malformed, unpaired or over-budget observations',()=>{
  const valid='ID,A\n1,2\n2,3';
  for(const s of [valid+'\n2,4',valid+'\n更正：3,5',valid+'\n更正：1,5\n更正：1,7',
    valid+'\n3,=1+1',valid+'\n3,5,x',valid+'\n3,'+'8'.repeat(128),'ID,A\n1,2','ID,A\n1,2\n2,'])
    assert.equal(table(s),undefined);
  for(const s of [valid,undefined,'Code,B\n1,2\n2,3','ID,B\n1,2\n3,3','ID,B\n1,2\n2,3\n3,4'])
    assert.equal(pairedView(table(valid),table(s)),undefined);
});

test('local readback review detects missing, extra, wrong and reordered facts without returning a write',()=>{
  const {reviewPairs}=require('../FlagDive/plugins/computer/paired-view.cjs');
  const a=table('编号,预算\n1,2\n3,4\n8,6'),b=table('编号,决算\n3,4\n1,5\n8,6\n更正：8,7');
  const s='不同的按编号从小到大，写编号和决算，用英文逗号隔开';
  const review=(text,speech=s)=>reviewPairs(a,b,speech,text);
  assert.deepEqual(review('1,5,8,7'),{issue:null,rows:2,columnKnown:true});
  for(const [value,issue] of [['1,5','count'],['1,5,3,4,8,7','count'],['1,5\\n8,7','separator'],
    ['1,5,1,5','keys'],['8,7,1,5','keys'],['1,2,8,6','values']])assert.equal(review(value).issue,issue);
  assert.deepEqual(review('8 7 1 5','不一致的按编号降序用空格'),{issue:null,rows:2,columnKnown:false});
  assert.equal(review('3,4',s.replace('不同','相同')).issue,null);
  for(const hint of ['','写编号',s+'改成降序',s+'和相同的',s+'或空格',s+'和预算'])
    assert.equal(review('1',hint),undefined);
});

test('align unequal sets without selecting or filling missing rows',()=>{
  const {alignedRows}=require('../FlagDive/plugins/computer/paired-view.cjs');
  const left='ID,Limit\n3,15\n1,40',right='ID,Now,State\n9,77,Y\n1,6,N';
  assert.equal(alignedRows(['Sample.txt',left,right]),'ID | Limit | Now | State\n1 | 40 | 6 | N\n3 | 15 | — | —\n9 | — | 77 | Y');
  for(const bad of [left,right+'\n1,7,Y',right.replace('1,6','4,6'),right.replace('ID','Item'),
    right.replace('6,N','6,'),right.replace(',Now',',Limit')])assert.equal(alignedRows([left,bad]),undefined);
});
