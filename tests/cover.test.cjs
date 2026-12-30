'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {livePlugin}=require('../FlagDive/plugins/keynote/live.cjs');

const options={single:true,cover:true};
const args={title:'河岸',body:'自然课堂 ｜ 观察河岸 | 水流 ｜ 植物 | 溪石',layout:'Title Slide'};

test('cover preserves five model-supplied fields through the Pi dispatcher',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const pages=[];
  const plugin=livePlugin(pages,{...options,terms:['自然课堂']});
  const runtime=createRuntime({plugins:[plugin]});
  assert.deepEqual(runtime.declarations.map(t=>t.name),['add_slide']);
  const result=await runtime.dispatch({id:'cover',name:'add_slide',args,signal:new AbortController().signal,
    execute:async validated=>{
      const edit=plugin.parseEdit('add_slide',validated);
      plugin.validateHint(edit);
      return edit;
    }});
  assert.deepEqual(result,{edits:[{kind:'insert',page:{
    title:args.title,layout:'封面',body:'自然课堂|观察河岸|水流|植物|溪石',cover:true
  }}],exportFile:false});
  assert.throws(()=>plugin.validateHint(plugin.parseEdit('add_slide',{...args,body:'A|B|C|D|E'})),/自然课堂/);
  pages.push(result.edits[0].page);
  assert.throws(()=>plugin.validateHint(result),/已创建/);
});

test('cover rejects incomplete inputs and never splits ordinary slides',()=>{
  const cover=livePlugin([],options);
  const lines=cover.parseEdit('add_slide',{...args,layout:'cover',body:'A\nB\nC\nD\nE'});
  assert.equal(lines.edits[0].page.body,'A|B|C|D|E');
  for(const body of ['A|B|C|D','A|B|C|D|E|F','A|B| |D|E','A|B|C|D|','A|B\nC|D|E|F'])
    assert.throws(()=>cover.parseEdit('add_slide',{...args,body}),/四个/);
  assert.throws(()=>cover.parseEdit('add_slide',{...args,layout:'unknown'}));
  assert.throws(()=>livePlugin([],{cover:true}));
  const regular=livePlugin([],{single:true}).parseEdit('add_slide',args).edits[0].page;
  assert.equal(regular.body,args.body);
  assert.equal(regular.cover,undefined);
});

test('cover can only change its title and must respect the exact quoted correction',()=>{
  const page=livePlugin([],options).parseEdit('add_slide',args).edits[0].page;
  const plugin=livePlugin([page],{...options,hint:'改成“河岸，清晨”'});
  const change=(field,text)=>plugin.parseEdit('replace_text',{field,text,export:false});
  assert.deepEqual(plugin.tools().map(t=>t.name),['replace_text']);
  plugin.validateHint(change('title','河岸，清晨'));
  assert.throws(()=>plugin.validateHint(change('title','河岸,清晨')),/重新调用/);
  assert.throws(()=>plugin.validateHint(change('body','河岸，清晨')),/主标题/);
  assert.throws(()=>plugin.validateHint(plugin.parseEdit('add_slide',args)),/主标题/);
});
