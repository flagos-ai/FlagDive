// Offline regression for the recorded point predictions. No inference or service.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {loadE4} from './e4.mjs';
import {render,center} from './camera.mjs';
import {prepare,transfer} from './transfer.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'}
}});
const create=await loadE4(values.root);
const csv=await readFile(new URL('../../docs/rua-pairs.csv',import.meta.url),'utf8');
const [header,...lines]=csv.trim().split('\n');
assert.equal(lines.length,28);
let matches=0;
for(const line of lines){
  const valuesByColumn=line.split(',');
  const sample=Object.fromEntries(header.split(',').map((key,i)=>[key,valuesByColumn[i]]));
  const moving=sample.belt==='moving';
  const color=sample.color;
  const point={x:+sample.x,y:+sample.y};
  let jpeg;
  for(const mode of ['raw','replay']){
    const game=await create({level:1,seed:+sample.seed});
    const row={};
    try{
      prepare(game,+sample.ticks,moving);
      async function camera(){
        if(!jpeg){
          jpeg=await render(values.python,create.cameraInput(game));
          if(createHash('sha256').update(jpeg,'base64').digest('hex')===sample.jpeg_sha256)matches++;
        }
        return jpeg;
      }
      async function predict(input){
        assert.deepEqual(input,{color,jpeg});
        if(mode==='raw')return {point,frames:0};
        const refined=await center(values.python,jpeg,point);
        // Allow a single normalized pixel unit across render backends.
        assert(Math.abs(refined.x-sample.centered_x)<=1&&Math.abs(refined.y-sample.centered_y)<=1);
        return {point:refined,frames:0};
      }
      const trial=transfer({game,color,moving,camera,predict,row});
      if(sample[mode+'_settled']==='no_motion'){
        await assert.rejects(trial,/Point outside pickup area/);
        assert.equal(game.events.some(event=>event.type==='grip'),false);
        continue;
      }
      if(sample[mode+'_settled']==='A')await trial;
      else await assert.rejects(trial,/Effect not verified/);
      assert.equal(+row.lift,+sample[mode+'_lift']);
      assert.equal(+row.retained,+sample[mode+'_retained']);
      assert.equal(row.settled,sample[mode+'_settled']);
    }finally{game.dispose()}
  }
}
console.log(JSON.stringify({pairs:lines.length,identical_jpegs:matches}));
