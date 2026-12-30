'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fromCells,tableTools,TableActions}=require('../../FlagDive/solo/table.cjs');
const cells=[['标签','地点','余量'],['K5','桃园','16'],['K6','长林','98']]
  .flatMap((row,i)=>row.map((text,j)=>({text,x:.1+.3*j,y:.2+.08*i,confidence:.97})));
test('resolve actual header names in requested order from cell coordinates',()=>{
  assert.deepEqual(fromCells(cells,'K6','读地点'),{text:'长林',columns:['地点']});
  assert.equal(fromCells(cells,'K5','按余量和地点用斜杠分隔').text,'16/桃园');
  assert.equal(fromCells(cells,'K6','按地点和余量用短横线').text,'长林-98');
  assert.deepEqual(tableTools().map(t=>t.name),['save_table','calculate_and_save','switch_app']);
});
test('ambiguous or missing cells cannot supply a value',()=>{
  assert.equal(fromCells(cells,'K7','地点'),null);
  assert.equal(fromCells(cells,'K5','行数'),null);
  assert.equal(fromCells(cells,'K6','地点和余量'),null);
  assert.equal(fromCells(cells.slice(0,-1),'K6','余量'),null);
  assert.equal(fromCells(cells.concat(cells[4]),'K5','地点'),null);
});
test('preview acknowledgement names the available table tool',async()=>{
  const driver=Object.assign(Object.create(TableActions.prototype),{check(){},count:0,allowed:['Preview'],
    current:async()=>({app:'Preview'}),seenSource:true});
  const result=await driver.call('switch_app',{app:'preview'},{});
  assert.ok(result.ok&&result.message.includes(tableTools()[0].name));
  assert.ok(!result.message.includes('save_text'));
});
