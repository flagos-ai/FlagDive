'use strict';
// Synthetic order history. No task data is included in the controller's grants.
const {randomInt}=require('node:crypto');
function shuffle(input){
  const rows=input.slice();
  for(let n=rows.length;n>1;n--){
    const i=randomInt(n);
    [rows[i],rows[n-1]]=[rows[n-1],rows[i]];
  }
  return rows;
}
function material(pair){
  // Only data from the two synthetic inputs may be reused. Never accept HTML,
  // previous model output, judge metadata or extra fields from an old run.
  if(pair!==undefined){
    if(!pair||Object.keys(pair).sort().join(',')!=='ledger,source'||
       typeof pair.source!=='string'||typeof pair.ledger!=='string'||
       !/^单号,订单金额(?:\n\d{3},\d{2}){5}$/.test(pair.source)||
       !/^单号,实收金额(?:\n\d{3},\d{2}){5}\n更正：\d{3},\d{2}$/.test(pair.ledger))
      throw Error('Invalid paired inputs');
    return {source:pair.source,ledger:pair.ledger};
  }
  const ids=new Set(),prices=new Set();
  while(ids.size<5)ids.add(randomInt(100,1000));
  while(prices.size<8)prices.add(randomInt(10,100));
  const amounts=[...prices];
  const orders=Array.from(ids,(id,i)=>[id,amounts[i]]);
  const receipts=orders.map(([id,amount],i)=>[id,i===0?amounts[5]:i===1?amounts[6]:amount]);
  // The amended payment either resolves a discrepancy or introduces one.
  const i=randomInt(2)?0:2;
  const amendment=[orders[i][0],i===0?orders[i][1]:amounts[7]];
  const lines=rows=>rows.map(row=>row.join(',')).join('\n');
  return {source:'单号,订单金额\n'+lines(shuffle(orders)),
    ledger:'单号,实收金额\n'+lines(shuffle(receipts))+'\n更正：'+amendment.join(',')};
}
// Reparse the displayed artifacts after the trial rather than using generator indices.
function reconcile(source,ledger){
  const orders=new Map(),paid=new Map();
  function parse(row){
    if(!/^\d{3},\d{2}$/.test(row))throw Error('Invalid row');
    return row.split(',').map(Number);
  }
  function load(text,header,dest){
    const [label,...rows]=text.split('\n');
    if(label!==header||rows.length!==5)throw Error('Invalid table');
    for(const row of rows)dest.set(...parse(row));
    if(dest.size!==5)throw Error('Duplicate ID');
  }
  load(source,'单号,订单金额',orders);
  const parts=ledger.split('\n更正：');
  if(parts.length!==2)throw Error('Missing or ambiguous amendment');
  load(parts[0],'单号,实收金额',paid);
  const [id,amount]=parse(parts[1]);
  if(!paid.has(id)||[...orders.keys()].some(k=>!paid.has(k)))throw Error('Unmatched ID');
  paid.set(id,amount);
  return [...paid].filter(([k,v])=>v!==orders.get(k)).sort(([a],[b])=>a-b).flat().join(',');
}
module.exports={material,reconcile};
