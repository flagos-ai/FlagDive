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
