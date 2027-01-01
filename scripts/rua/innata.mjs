// Export camera-only inputs or score one prediction per archived request.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {loadE4} from './e4.mjs';
import {render,project} from './camera.mjs';
import {prepare,transfer} from './transfer.mjs';

const {values:{root,python,dir,predictions}}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},
  dir:{type:'string',default:'experiments/rua/innata/images'},
  predictions:{type:'string'}
}});
const create=await loadE4(root);
const csv=await readFile(new URL('../../docs/rua-pairs.csv',import.meta.url),'utf8');
const [header,...lines]=csv.trim().split('\n');
const results=predictions?(await readFile(predictions,'utf8')).trim().split('\n').map(s=>JSON.parse(s)):null;
assert.equal(lines.length,28);
if(results)assert.equal(results.length,lines.length);
else await mkdir(dir,{recursive:true});
const requests=[];
for(const [i,line] of lines.entries()){
  const fields=line.split(',');
  const sample=Object.fromEntries(header.split(',').map((k,j)=>[k,fields[j]]));
  const {belt,color,jpeg_sha256:sha}=sample;
  const moving=belt==='moving';
  const game=await create({level:1,seed:+sample.seed});
  try{
    prepare(game,+sample.ticks,moving);
    const file=dir+'/'+sha+'.jpg';
    const image=results?await readFile(file):Buffer.from(await render(python,create.cameraInput(game)),'base64');
    assert.equal(createHash('sha256').update(image).digest('hex'),sha);
    if(!results){
      await writeFile(file,image);
      requests.push({sha,color});
      continue;
    }
    const {sha:id,color:target,point}=results[i];
    assert.deepEqual([id,target],[sha,color]);
    const row={belt,seed:+sample.seed,color,baseline:sample.raw_settled==='A',success:false};
    try{
      if(!point)throw Error('Invalid camera point');
      project(point);
      await transfer({game,color,moving,row,camera:async()=>image.toString('base64'),
        predict:async()=>({point,frames:1})});
      row.success=true;
    }catch(e){
      if(!/Invalid camera point|Point outside pickup area|Effect not verified/.test(e.message))throw e;
      row.error=e.message;
    }
    delete row.wall_ms; // Offline replay excludes inference.
    console.log(JSON.stringify(row));
  }finally{game.dispose()}
}
if(!results)await writeFile(dir+'/requests.json',JSON.stringify(requests));
