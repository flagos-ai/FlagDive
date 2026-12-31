'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {material,expected}=require('../bench/reconcile/restock.cjs');
const {table}=require('../FlagDive/plugins/computer/paired-view.cjs');

test('shortages require both sources, exclusion, subtraction and numeric order',()=>{
  const fixture={source:'货号,下限\n869,54\n356,32\n563,91\n652,50',
    ledger:'货号,库存,状态\n869,35,正常\n356,11,冻结\n652,50,正常\n123,15,正常\n563,84,正常\n981,60,正常'};
  assert.equal(expected(fixture),'563,7,869,19');
});
test('synthetic stock remains visible in a single receipt without paired assistance',()=>{
  for(let i=0;i<100;i++){
    const f=material();
    assert.ok(f.ledger.length<128&&f.source.length<128);
    assert.equal(table(f.ledger),undefined);
    assert.match(expected(f),/^\d{3},\d{1,2},\d{3},\d{1,2}$/);
  }
});

test('paired stock accepts only two raw, complete, unique fixture views',()=>{
  const v=material();
  assert.deepEqual(material(v),v);
  const [label,a,b,c,d]=v.source.split('\n');
  for(const bad of [null,[],{...v,answer:expected(v)},{...v,ledger:v.ledger+'</pre>'},
    {...v,source:[label,a,b,c,c].join('\n')},{...v,source:[label,a,b,c,d+'a'].join('\n')}])
    assert.throws(()=>material(bad),/Invalid stock/);
});
