'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {openText}=require('../FlagDive/plugins/computer/text-source.cjs');
test('only a granted local file and two matching foreground readbacks return a read-only observation',async t=>{
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'flagdive-file-')));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const filename='source.txt';
  await fs.writeFile(path.join(root,filename),'from disk');
  await fs.symlink(path.join(root,filename),path.join(root,'link.txt'));
  let launches=0,reads=0;
  const input={root,base:root,filename,signal:new AbortController().signal,
    launch:async()=>{launches++},
    invoke:async(_,r)=>{reads++;return {...r,ok:true,pid:2,window:7,front:true,text:'from AX'}}};
  for(const name of ['../source.txt','link.txt','.hidden.txt','source.html'])
    await assert.rejects(openText({...input,filename:name}));
  assert.equal(launches,0);
  const result=await openText(input);
  assert.equal(launches,1);
  assert.equal(reads,2);
  assert.equal(result.elements[0].text,'from AX');
  assert.equal(result.elements[0].editable,false);
  await assert.rejects(openText({...input,invoke:async(...args)=>({...await input.invoke(...args),window:reads})}),/changed/);
});
