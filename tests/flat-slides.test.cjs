'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {command}=require('../FlagDive/plugins/keynote/slides.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const name='write_and_export_pptx';
const parse=slides=>command(name,{slides}).pages;

test('complete flat triples keep titles, bodies, repeated layouts and order intact',()=>{
  const pages=['5|Aβ|甲 乙','1|C|D','5|E|F','3|G|H','6|I|J','2|K|L'];
  assert.deepEqual(parse(pages.join('|')),parse(pages.join(';')));
  assert.deepEqual(parse('1|A|B|4|C|D'),parse('封面｜A｜B；流程|C|D'));
  assert.equal(parse(Array(16).fill('3|A|B').join('|')).length,16);
});

test('reject partial, mixed, nonnumeric or unsafe flat batches as a whole',()=>{
  for(const value of [
    '1|A|B|2|C','1|A|B|2|C|D|','1|A|B|2||D','1|A|B|2|C| ',
    '1|A|B|0|C|D','7|A|B|2|C|D','1|A|B|流程|C|D','封面|A|B|2|C|D',
    '1|A|B|2|C|D;3|E|F','1|A|B|2|C|D\n','1|A|B|2|C|D；',
    '1|A｜B|C|2|D|E','1|A|B\\|2|C|D','1|A|B|2|C|D end of listen',
    '1|A|B|2|C|<|','1|A|B|2|C|D\u2028','1|A|B|2|C|\u200b',
    '1|A|B|2|'+'文'.repeat(73)+'|D','1|A|B|2|C|'+'D'.repeat(201),
    Array(17).fill('1|A|B').join('|')
  ])assert.throws(()=>parse(value),JSON.stringify(value));
});

test('reply text can never trigger a presentation command',()=>{
  const slides='1|A|B|2|C|D',calls=[];
  assert.throws(()=>command('text',{slides}));
  assert.throws(()=>command(name,{slides,other:'x'}));
  const session=new Realtime({scope:'presentation',tools:[{name}],emit:()=>{},onCall:(...args)=>calls.push(args)});
  session.state='ready';
  session.event({type:'response.output_audio_transcript.delta',delta:slides});
  session.event({type:'response.output_text.delta',delta:JSON.stringify({name,slides})});
  assert.deepEqual(calls,[]);
});
