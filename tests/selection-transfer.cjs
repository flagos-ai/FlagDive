#!/usr/bin/env node
'use strict';
// Independent read-only transfer. No actor, task, click location, marked
// image or earlier response. The judge scores only after the session ends.
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {image}=require('./browser-options.cjs');
const {read}=require('./browser-changes.cjs');
const hash=data=>createHash('sha256').update(data).digest('hex');

function states(seed){
  assert.match(seed,/^[a-f0-9]{16}$/);
  const jobs=[];
  for(let layout=0;layout<20;layout++){
    const id=seed+'-'+layout;
    const mix=(values,salt)=>values.map(v=>[hash(id+salt+v),v]).sort().map(p=>p[1]);
    const names=mix(['Box','Lake','Port','Star','Bay','Park'],'layout')
      .map(n=>n+' '+(10+parseInt(hash(id+n).slice(0,4),16)%90));
    const order=mix(names,'choice');
    for(const size of [0,1,2])jobs.push({layout,kind:layout%2?'multiple':'checkbox',size,
      names,selected:order.slice(0,size),rank:hash(id+'-'+size)});
  }
  return jobs.sort((a,b)=>a.rank<b.rank?-1:1);
}

async function main(folder,seed){
  const jobs=states(seed),browser=await require(resolve(folder)).chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true,
      serviceWorkers:'block',permissions:[],acceptDownloads:false});
    for(const {layout,kind,size,names,selected} of jobs){
      const options=kind==='multiple'?'<select multiple size="6">'+
        names.map(n=>'<option>'+n+'</option>').join('')+'</select>':
        names.map(n=>'<label><input type="checkbox" value="'+n+'">'+n+'</label>').join('');
      await page.setContent('<style>body{margin:120px;font:32px sans-serif}select{font:inherit;width:520px}'+
        'label,option{display:block;padding:16px}input{width:26px;height:26px;margin-right:20px}</style>'+
        '<h2>Locations</h2>'+options);
      await page.evaluate(active=>{
        for(const box of document.querySelectorAll('input'))box.checked=active.includes(box.value);
        for(const item of document.querySelectorAll('option'))item.selected=active.includes(item.value);
      },selected);
      const {jpeg}=await image(page,0);
      const row={seed,layout,kind,size,digest:hash(jpeg)};
      let labels;
      try{labels=await read(jpeg,row,true)}catch{row.failed=true}
      const current=await page.evaluate(()=>[...document.querySelectorAll('input:checked,option:checked')].map(e=>e.value));
      assert.deepEqual(current.sort(),selected.sort());
      assert.ok(await page.evaluate(()=>{
        const list=document.querySelector('select');
        if(list&&list.scrollHeight>list.clientHeight+1)return false;
        return [...document.querySelectorAll('label,select')].every(el=>{
          const r=el.getBoundingClientRect();
          return r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth;
        });
      }));
      assert.equal((await image(page,1)).jpeg,jpeg);
      row.returned=Array.isArray(labels);
      row.count=labels?.length;
      row.exact=row.returned&&labels.length===current.length&&labels.every(v=>current.includes(v));
      row.extra=labels?.filter(v=>!current.includes(v)).length;
      console.log(JSON.stringify(row));
    }
  }finally{await browser.close()}
}
if(require.main===module)main(...process.argv.slice(2)).catch(err=>{
  console.error(err.name);process.exitCode=1;
});
module.exports={states};
