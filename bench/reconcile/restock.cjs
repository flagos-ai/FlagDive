'use strict';
// Private synthetic inputs. The assignment and solution stay outside the
// controller. Unrelated rows and a held shortage defeat single-table filters.
const {randomInt}=require('node:crypto');
function shuffle(items){
  for(let i=items.length-1;i>0;i--){
    const j=randomInt(i+1);
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}
function material(input){
  if(input!==undefined){
    if(!input||Object.keys(input).sort().join(',')!=='ledger,source'||
        typeof input.source!=='string'||typeof input.ledger!=='string'||
        !/^货号,下限(?:\n[1-9]\d\d,[1-9]\d){4}$/.test(input.source)||
        !/^货号,库存,状态(?:\n[1-9]\d\d,[1-9]\d,(?:正常|冻结)){6}$/.test(input.ledger))
      throw Error('Invalid stock material');
    const ids=text=>new Set(text.split('\n').slice(1).map(line=>line.slice(0,3)));
    const source=ids(input.source),ledger=ids(input.ledger);
    if(source.size!==4||ledger.size!==6||![...source].every(key=>ledger.has(key)))
      throw Error('Invalid stock keys');
    return input;
  }
  const keys=new Set();
  while(keys.size<6)keys.add(randomInt(100,1000));
  const rows=[...keys].map((id,i)=>{
    const min=randomInt(30,90);
    const stock=i===3?min+randomInt(10):min-randomInt(1,20);
    return {id,min,stock,state:i===2?'冻结':'正常'};
  });
  const levels=shuffle(rows.slice(0,4)).map(r=>[r.id,r.min].join(','));
  const inventory=shuffle(rows).map(r=>[r.id,r.stock,r.state].join(','));
  return {source:['货号,下限',...levels].join('\n'),ledger:['货号,库存,状态',...inventory].join('\n')};
}
function expected({source,ledger}){
  const limits=new Map(source.split('\n').slice(1).map(line=>line.split(',')));
  return ledger.split('\n').slice(1).map(line=>line.split(','))
    .filter(([id,stock,state])=>state==='正常'&&limits.has(id)&&Number(stock)<Number(limits.get(id)))
    .map(([id,stock])=>[id,limits.get(id)-stock])
    .sort(([a],[b])=>a-b).flat().join(',');
}
module.exports={material,expected};
