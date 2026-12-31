'use strict';

// Only complete, single-element, two-column observations fit this view.
// Keep decimal strings exact. Never infer missing rows or duplicate precedence.
function table(text){
  if(typeof text!=='string'||text.length>128)return;
  const [header,...lines]=text.replaceAll('\r\n','\n').split('\n');
  const labels=header.match(/^([\p{L}_][\p{L}\d_ ]{0,15})([,\t])([\p{L}_][\p{L}\d_ ]{0,15})$/u);
  if(!labels||labels[1]===labels[3]||lines.length<2)return;
  const rows=new Map(),updated=new Set();
  for(const line of lines){
    const fields=line.replace(/^(?:更正|Correction)[:：] */i,'');
    const parts=fields.split(labels[2]);
    const [id,value]=parts;
    if(parts.length!==2||!/^\d{1,12}$/.test(id)||!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))return;
    const update=fields!==line;
    if(rows.has(id)!==update||updated.has(id))return;
    if(update)updated.add(id);
    rows.set(id,value);
  }
  if(rows.size>=2)return {key:labels[1],column:labels[3],rows,updated};
}

// Symmetric read-only grouping. No task, filter, projection or write arguments.
function pairedView(a,b){
  if(!a||!b||a.key!==b.key||a.column===b.column||a.rows.size!==b.rows.size)return;
  const same=[],different=[];
  const canonical=s=>s.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'').replace(/^-0$/,'0');
  for(const id of [...a.rows.keys()].sort((x,y)=>Number(x)-Number(y))){
    if(!b.rows.has(id))return;
    const left=a.rows.get(id),right=b.rows.get(id);
    const group=canonical(left)===canonical(right)?same:different;
    group.push(id+' | '+left+' | '+right);
  }
  return {rows:a.rows.size,
    updated:a.updated.size+b.updated.size,
    text:[a.key+' | '+a.column+' | '+b.column,'相同 '+same.length+' 行',...same,
      '不同 '+different.length+' 行',...different].join('\n')};
}
module.exports={table,pairedView};
