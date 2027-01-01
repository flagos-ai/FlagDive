// A long model run may be collected in four counterbalanced blocks. Keep
// the first result for every requested slot and reject partial or rerun data.
import {readFileSync} from 'node:fs';

export function joinBlocks(rows){
  const pairs=new Map();
  for(const row of rows){
    const {seed,ticks,color,moving,first,mode,policy,image}=row;
    if(mode!=='independent'||policy!=='autonomous'||!['gui','native'].includes(first)||
      !['red','blue'].includes(color)||typeof moving!=='boolean'||!image||(!row.gui&&!row.native))
      throw Error('Invalid autonomous trial');
    const key=JSON.stringify([seed,ticks,color,moving]);
    const pair=pairs.get(key)??{seed,ticks,color,moving,first,mode,policy,image};
    if(pair.image!==image||pair.first!==first)throw Error('Mismatched pair');
    for(const arm of ['gui','native']){
      if(!row[arm])continue;
      if(pair[arm])throw Error('Duplicate trial');
      if(row[arm].steps[0]?.image!==image)throw Error('Initial frame mismatch');
      pair[arm]=row[arm];
    }
    pairs.set(key,pair);
  }
  const sorted=[...pairs.values()].sort((a,b)=>a.moving-b.moving||a.seed-b.seed||b.color.localeCompare(a.color));
  if(!sorted.length||sorted.some(p=>!p.gui||!p.native))throw Error('Incomplete pairs');
  return sorted;
}

if(import.meta.main){
  const rows=process.argv.slice(2).flatMap(file=>readFileSync(file,'utf8').trim()
    .split(/\r?\n/).map(line=>JSON.parse(line)));
  const pairs=joinBlocks(rows);
  const reference=JSON.parse(readFileSync(new URL('../../docs/rua-matched.json',import.meta.url),'utf8'))
    .filter(r=>r.mode==='independent');
  const fields=['seed','ticks','color','moving','first','image'];
  if(pairs.length!==reference.length||reference.some(r=>!pairs.some(p=>fields.every(k=>p[k]===r[k]))))
    throw Error('Suite differs from matched fixtures');
  process.stdout.write('[\n'+pairs.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n');
}
