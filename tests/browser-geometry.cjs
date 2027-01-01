#!/usr/bin/env node
'use strict';
// Offline instrument calibration only. No agent, proposals or task data.
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {image,post}=require('./browser-options.cjs');
const {command}=require('../benchmarks/verified.cjs');

async function main(folder){
  const {chromium}=require(resolve(folder));
  const browser=await chromium.launch();
  try{
    const viewport={width:1920,height:1080};
    const page=await browser.newPage({viewport,offline:true,serviceWorkers:'block',permissions:[]});
    await page.setContent('<style>*{margin:0;overflow:hidden}</style>');
    const {jpeg}=await image(page,0);
    const screen=await page.evaluate(async encoded=>{
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
      window.hits=[];
      document.addEventListener('pointerdown',e=>window.hits.push([e.clientX,e.clientY]));
      return [bitmap.width,bitmap.height,innerWidth,innerHeight,devicePixelRatio];
    },jpeg);
    assert.deepEqual(screen,[1920,1080,1920,1080,1]);
    // Probe actual viewport pixels, independently invert to the tool scale,
    // then measure physical event error against the original pixel.
    const samples=[];
    for(const x of [0,1,128,320,715,959,960,1333,1850,1918,1919]){
      for(const y of [0,1,75,270,539,540,749,988,1078,1079]){
        const point=[Math.round(1000*x/1919),Math.round(1000*y/1079)].join(',');
        const input=command('click',{point});
        assert.deepEqual(input,command('pointer',{point,kind:'click'}));
        samples.push([x,y]);
        await post(page,input);
      }
    }
    const hits=await page.evaluate(()=>window.hits);
    assert.equal(hits.length,samples.length);
    const worst=[0,1].map(axis=>Math.max(...hits.map((hit,i)=>Math.abs(samples[i][axis]-hit[axis]))));
    console.log(JSON.stringify({chromium:browser.version(),screen,samples:samples.length,hits:hits.length,worst}));
    assert.ok(Math.max(...worst)<=1);
  }finally{await browser.close()}
}
if(require.main===module)main(process.argv[2]).catch(err=>{console.error(err);process.exitCode=1});
