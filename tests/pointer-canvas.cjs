#!/usr/bin/env node
'use strict';
// Offline calibration on a blank page. No model, fixture, action or answer.
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {render}=require('../benchmarks/pointer-view.cjs');
const {image}=require('./browser-options.cjs');

async function main(folder){
  const {chromium}=require(resolve(folder));
  const browser=await chromium.launch();
  try{
    const offline={viewport:{width:1920,height:1080},offline:true,permissions:[],serviceWorkers:'block'};
    const page=await browser.newPage(offline),renderer=await browser.newPage(offline);
    const {jpeg}=await image(page,0);
    const cases=[[960,540],[0,0],[1919,1079]];
    for(const [x,y] of cases){
      for(const mark of [false,true]){
        const encoded=await renderer.evaluate(render,{jpeg,x,y,mark});
        const pixels=await renderer.evaluate(async({encoded,x,y})=>{
          const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
          const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
          const {width,height}=bitmap;
          const ctx=new OffscreenCanvas(width,height).getContext('2d');
          ctx.drawImage(bitmap,0,0);
          bitmap.close();
          const color=offset=>[...ctx.getImageData(x+(x>width/2?-offset:offset),y,1,1).data];
          return {width,height,center:color(0),border:color(26),far:color(64)};
        },{encoded,x,y});
        const white=[255,255,255,255];
        assert.deepEqual([pixels.width,pixels.height],[1920,1080]);
        assert.deepEqual(pixels.center,white);
        assert.deepEqual(pixels.far,white);
        if(mark)assert.ok(pixels.border[0]>pixels.border[1]+60);
        else assert.deepEqual(pixels.border,white);
      }
    }
    await assert.rejects(renderer.evaluate(render,{jpeg,x:1920,y:0,mark:true}),/click outside/);
    assert.equal((await image(page,1)).jpeg,jpeg);
    console.log(JSON.stringify({chromium:browser.version(),cases:cases.length,sourceUnchanged:true}));
  }finally{await browser.close()}
}
main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1});
