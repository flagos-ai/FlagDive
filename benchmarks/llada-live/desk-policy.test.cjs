'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {instructionProfile,tools}=require('./desk-run.cjs');
const {configureOmni}=require('../../FlagDive/solo/omni.cjs');

test('early reversible actions change only the instruction, with no task clues',()=>{
  const session={tools:structuredClone(tools),sglang:{}};
  configureOmni(session);
  const baseline=structuredClone(session);
  instructionProfile(session,'original');
  assert.deepEqual(session,baseline);
  instructionProfile(session,'responsive');
  const {instructions,...after}=session;
  assert.deepEqual({...after,instructions:baseline.instructions},baseline);
  assert.match(instructions,/听完整条指令后才能写入/);
  assert.match(instructions,/必须立即调用 finish/);
  assert.doesNotMatch(instructions,/编号|物品|浏览器|文本编辑/);
  assert.throws(()=>instructionProfile(session,'responsive'));
  assert.throws(()=>instructionProfile(session,'other'));
});
