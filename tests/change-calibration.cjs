#!/usr/bin/env node
'use strict';
// No model or network. Verify the read-only magnifier against a real
// browser capture including edge clipping, motion and resolution changes.
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {views}=require('./browser-changes.cjs');
const {image}=require('./browser-options.cjs');

async function main(folder){
  const {chromium}=require(resolve(folder)),browser=await chromium.launch();
  try{
    const settings={viewport:{width:1920,height:1080},permissions:[],offline:true,serviceWorkers:'block'};
    const page=await browser.newPage(settings),renderer=await browser.newPage(settings);
    const capture=async()=> (await image(page,0)).jpeg;
    const blank=await capture();
    assert.equal(await views(renderer,blank,blank),null);
    const samples=[[0,0],[920,500],[1840,1000]];
    for(const [x,y] of samples){
      await page.setContent('<div style="position:absolute;background:#000;width:80px;height:80px;'+
        'left:'+x+'px;top:'+y+'px"></div>');
      const after=await capture();
      const projected=await views(renderer,blank,after);
      assert.equal(projected.area,.25);
      for(const name of ['full','crop']){
        const sample=await renderer.evaluate(async jpeg=>{
          const data=Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0));
          const pic=await createImageBitmap(new Blob([data],{type:'image/jpeg'}));
          const {width,height}=pic;
          const ctx=new OffscreenCanvas(width,height).getContext('2d');
          ctx.drawImage(pic,0,0);
          pic.close();
          const pixels=ctx.getImageData(0,0,width,height).data;
          let dark=0;
          for(let i=0;i<pixels.length;i+=4)if(pixels[i]<64)dark++;
          return [width,height,dark];
        },projected[name]);
        assert.deepEqual(sample,name==='full'?[1920,1080,6400]:[960,540,6400]);
      }
      assert.equal(await capture(),after);
    }
    await page.setContent('<style>body{background:black}</style>');
    assert.equal(await views(renderer,blank,await capture()),null);
    await page.setViewportSize({width:1280,height:720});
    await assert.rejects(views(renderer,blank,await capture()),/surface size changed/);
    console.log(JSON.stringify({chromium:browser.version(),samples:samples.length,sourceUnchanged:true}));
  }finally{await browser.close()}
}
main(process.argv[2]).catch(err=>{console.error(err);process.exitCode=1});
