'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {livePlugin}=require('../FlagDive/plugins/keynote/live.cjs');

const options={single:true,cover:true};
const args={title:'河岸',eyebrow:'自然课堂',subtitle:'观察河岸',focus1:'水流',focus2:'植物',focus3:'溪石'};
const legacy={title:'河岸',body:'自然课堂 ｜ 观察河岸 | 水流 ｜ 植物 | 溪石',layout:'Title Slide'};

test('Pi requires six independent cover fields and the adapter preserves each value',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const pages=[];
  const plugin=livePlugin(pages,{...options,terms:['自然课堂']});
  const runtime=createRuntime({plugins:[plugin]});
  assert.deepEqual(runtime.declarations.map(t=>t.name),['add_slide']);
  const [tool]=runtime.declarations;
  assert.deepEqual(tool.parameters.required,Object.keys(args));
  assert.deepEqual(Object.keys(tool.parameters.properties),Object.keys(args));
  assert.doesNotMatch(JSON.stringify(tool),/[|｜]|分隔|竖线/);
  for(const invalid of [legacy,{...args,focus1:1}]){
    let called=false;
    await assert.rejects(runtime.dispatch({id:'bad',name:'add_slide',args:invalid,
      signal:new AbortController().signal,execute:async()=>{called=true}}));
    assert.equal(called,false);
  }
  const result=await runtime.dispatch({id:'cover',name:'add_slide',args,signal:new AbortController().signal,
    execute:async validated=>{
      const edit=plugin.parseEdit('add_slide',validated);
      plugin.validateHint(edit);
      return edit;
    }});
  assert.deepEqual(result,{edits:[{kind:'insert',page:{
    title:args.title,layout:'封面',body:'自然课堂|观察河岸|水流|植物|溪石',cover:true
  }}],exportFile:false});
  assert.throws(()=>plugin.validateHint(plugin.parseEdit('add_slide',{...args,eyebrow:'A'})),/自然课堂/);
  pages.push(result.edits[0].page);
  assert.throws(()=>plugin.validateHint(result),/已创建/);
});

test('cover rejects incomplete inputs and never splits ordinary slides',()=>{
  const cover=livePlugin([],options);
  for(const key of Object.keys(args)){
    const partial={...args};
    delete partial[key];
    assert.throws(()=>cover.parseEdit('add_slide',partial));
    for(const bad of ['',' ','A|B','A｜B','A\nB','A\u2028B','\u200b','end of listen',123,null])
      assert.throws(()=>cover.parseEdit('add_slide',{...args,[key]:bad}));
  }
  for(const bad of [legacy,{...args,export:true},{...args,title:'X'.repeat(73)},{...args,subtitle:'x'.repeat(200)}])
    assert.throws(()=>cover.parseEdit('add_slide',bad));
  assert.throws(()=>livePlugin([],{cover:true}));
  const regular=livePlugin([],{single:true}).parseEdit('add_slide',legacy).edits[0].page;
  assert.equal(regular.body,legacy.body);
  assert.equal(regular.cover,undefined);
});

test('cover can only change its title and must respect the exact quoted correction',()=>{
  const page=livePlugin([],options).parseEdit('add_slide',args).edits[0].page;
  const plugin=livePlugin([page],{...options,hint:'改成“河岸，清晨”'});
  const change=(field,text)=>plugin.parseEdit('replace_text',{field,text,export:false});
  assert.deepEqual(plugin.tools().map(t=>t.name),['replace_text']);
  assert.doesNotMatch(plugin.tools()[0].description,/[|｜]|分隔|竖线/);
  plugin.validateHint(change('title','河岸，清晨'));
  assert.throws(()=>plugin.validateHint(change('title','河岸,清晨')),/重新调用/);
  assert.throws(()=>plugin.validateHint(change('body','河岸，清晨')),/主标题/);
  assert.throws(()=>plugin.validateHint(plugin.parseEdit('add_slide',args)),/主标题/);
});
