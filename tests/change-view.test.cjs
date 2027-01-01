'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {changedRegion}=require('../FlagDive/plugins/computer/change-view.cjs');
const {score}=require('./browser-changes.cjs');

function frames(width=200,height=120){
  const a=new Uint8ClampedArray(width*height*4);
  return {a,b:a.slice(),width,height};
}
function draw({width,b},x,y,w,h,value=255){
  for(let i=y;i<y+h;i++){
    for(let j=x;j<x+w;j++)b[(i*width+j)*4+1]=value;
  }
}

test('noise, small blips and widespread motion do not select local evidence',()=>{
  const pair=frames();
  assert.equal(changedRegion(pair),null);
  draw(pair,0,0,200,120,31);
  assert.equal(changedRegion(pair),null);
  draw(pair,0,0,3,5);
  assert.equal(changedRegion(pair),null);
  draw(pair,196,116,4,4);
  assert.equal(changedRegion(pair),null);
  assert.throws(()=>changedRegion({...pair,width:199}),/invalid frame/);
  assert.throws(()=>changedRegion({...pair,b:new Uint8Array(0)}),/invalid frame/);
  assert.throws(()=>changedRegion({...pair,width:0}),/invalid frame/);
});

test('change bounds include all changed pixels with surrounding context, even at the edge',()=>{
  for(const [x,y] of [[0,0],[19,94],[100,60],[196,116]]){
    const pair=frames();
    draw(pair,x,y,4,4,32);
    const box=changedRegion(pair);
    assert.equal(box.width,100);
    assert.equal(box.height,60);
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=200&&box.y+box.height<=120);
    assert.ok(box.x<=x&&box.y<=y&&box.x+box.width>=x+4&&box.y+box.height>=y+4);
    assert.deepEqual(box,changedRegion({...pair,a:pair.b,b:pair.a}));
  }
  const pair=frames();
  draw(pair,10,40,100,12);
  const box=changedRegion(pair);
  assert.ok(box.width>=140&&box.x===0&&box.height>=84);
});

test('a changed value, an overinclusive readout and the complete set are separate scores',()=>{
  const labels=['Fir','Ash','Elm'],first={value:'Fir',values:['Fir','Elm']};
  const measure=text=>score(text,labels,first);
  assert.deepEqual(measure('FIR'),{returned:true,count:1,contains:true,clean:true,all:false});
  assert.deepEqual(measure('Fir Ash'),{returned:true,count:2,contains:true,clean:false,all:false});
  assert.deepEqual(measure('Elm Fir'),{returned:true,count:2,contains:true,clean:true,all:true});
  assert.equal(measure('first').contains,false);
  assert.equal(measure(undefined).clean,false);
  assert.equal(score('Fir',labels,undefined).clean,null);
});
