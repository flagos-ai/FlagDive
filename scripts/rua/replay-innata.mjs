// Check the recorded controller decisions in fresh E4 worlds. No model or camera.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {loadE4} from './e4.mjs';
import {prepare,runPick} from './transfer.mjs';
import {advance} from './tracking.mjs';
import {singleView} from './innata-aim.mjs';

const {values:{root,file,recovery}}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  recovery:{type:'string'},file:{type:'string',default:'docs/rua-innata-live.jsonl'}
}});
const samples=(await readFile(file,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
const create=await loadE4(root);
const unique=new Set();
const matched=new Map();
const refused=new Map();
const retries=recovery?(await readFile(recovery,'utf8')).trim().split('\n').map(s=>JSON.parse(s)):[];
let simulated=0;
for(const [i,sample] of [...samples,...retries].entries()){
  const {seed,ticks,speed,color,arm,views,raw,first_ms,image}=sample;
  const key=[seed,ticks,speed,color].join('/');
  assert(['A','B','C','D'].includes(arm));
  assert([30,60,90].includes(speed)&&['blue','red'].includes(color));
  assert.equal(new Map([[101,1800],[105,1950],[110,2100]]).get(seed),ticks);
  if(i<samples.length){
    assert(!unique.has(key+arm));
    unique.add(key+arm);
    const pair=matched.get(key)??{image};
    assert.equal(image,pair.image);
    if(arm!=='A'){
      pair.raw??=raw;
      assert.deepEqual(raw,pair.raw);
    }
    matched.set(key,pair);
    if(sample.error==='Unexpected server response: 503'){
      assert(arm==='A'&&!raw&&!sample.success&&!sample.views);
      refused.set(key,image);
      continue;
    }
  }else{
    assert(arm==='A'&&refused.get(key)===image);
    refused.delete(key);
  }
  assert(raw&&Number.isInteger(first_ms));
  simulated++;
  const game=await create({level:1,seed});
  const rate=speed/1000;
  const row={arm,raw,success:false};
  try{
    prepare(game,ticks,true,true);
    game.cfg={...game.cfg,speed:rate};
    async function aim(control){
      const {capture,waitUntil,move,now}=control;
      const frame=capture();
      const start=frame.captured_ms;
      if(arm==='C'||arm==='D'){
        await waitUntil(start+first_ms);
        return singleView(control,frame,row,rate);
      }
      // Replay stored RGB decisions, not the detector itself.
      const [first,second,last]=views;
      assert(first);
      advance(first.point,first.age,rate);
      assert(second);
      await waitUntil(start+second.time);
      const stage=capture();
      await waitUntil(start+second.time+second.age);
      await move(advance(second.point,second.age,rate).x,20,240,stage);
      assert(last);
      await waitUntil(start+last.time);
      assert.equal(now(),start+last.time);
      const final=capture();
      await waitUntil(start+last.time+last.age);
      const current=advance(last.point,last.age,rate);
      return {frame:final,x:current.x+Math.round(rate*1700),y:current.y};
    }
    try{
      await runPick({game,color,row,aim});
      row.success=true;
    }catch(e){row.error=e.message}
    for(const k of ['success','error','picked','lift','retained','settled','age_ms'])
      assert.equal(row[k],sample[k],key+arm+' '+k+' '+row.error);
  }finally{game.dispose()}
}
assert.equal(samples.length,72);
assert.equal(matched.size,18);
if(recovery)assert.equal(refused.size,0);
console.log({firstAttempts:samples.length,batches:matched.size,retries:retries.length,simulated});
