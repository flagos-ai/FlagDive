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

const canonical=s=>s.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'').replace(/^-0$/,'0');

// Symmetric read-only grouping. No task, filter, projection or write arguments.
function pairedView(a,b){
  if(!a||!b||a.key!==b.key||a.column===b.column||a.rows.size!==b.rows.size)return;
  const same=[],different=[];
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
// Check observed data against explicit constraints in the local speech.
// This checker returns a defect, never a replacement string or a desktop action.
function reviewPairs(a,b,spoken,text){
  if(!pairedView(a,b)||!spoken)return;
  const s=spoken.normalize('NFKC').replace(/\s/g,'');
  if(!s.includes(a.key)||/取消|先别|改成|改为|不要用|排除|只要前|前[一二三四五六七八九\d]|至少|大于|小于/.test(s))return;
  const different=/不一致|不同|不相同|不等/.test(s);
  const same=/一致|相同|相等/.test(s.replace(/不一致|不相同/g,''));
  const ascending=/升序|从小到大/.test(s),descending=/降序|从大到小/.test(s);
  const separators=[[/英文逗号|半角逗号/,','],[/中文逗号/,'，'],[/空格/,' '],[/分号/,';']].filter(([re])=>re.test(s));
  if(same===different||ascending===descending||separators.length!==1)return;
  const columns=[a,b].filter(t=>s.includes(t.column));
  if(columns.length>1)return;
  const ids=[...a.rows.keys()].filter(id=>(canonical(a.rows.get(id))!==canonical(b.rows.get(id)))===different)
    .sort((x,y)=>ascending?Number(x)-Number(y):Number(y)-Number(x));
  if(!ids.length||ids.some((id,i)=>i&&Number(id)===Number(ids[i-1])))return;
  const sep=separators[0][1],cells=text.split(sep);
  const issue=(!cells.every(c=>/^-?\d+(?:\.\d+)?$/.test(c))?'separator':
    cells.length!==2*ids.length?'count':
    ids.some((id,i)=>cells[2*i]!==id)?'keys':
    !(columns.length?columns:[a,b]).some(t=>ids.every((id,i)=>cells[2*i+1]===t.rows.get(id)))?'values':null);
  return {issue,rows:ids.length,columnKnown:columns.length===1,...(issue?{separator:sep}:{})};
}
module.exports={table,pairedView,reviewPairs};

// Lossless outer join of two small, unquoted AX tables. No row filters,
// arithmetic or projection. A dash denotes an absent key, never a zero.
function alignedRows(values){
  const parsed=[];
  for(const value of values){
    if(!value?.includes('\n'))continue;
    if(value.length>128)return;
    const [head,...body]=value.split(/\r?\n/).map(row=>row.split(','));
    if(head.length<2||head.length>4||!head.every(v=>/^[\p{L}_]{1,16}$/u.test(v))||body.length<2)return;
    const rows=new Map();
    for(const [key,...cells] of body){
      if(!/^\d{1,12}$/.test(key)||rows.has(key)||cells.length!==head.length-1||
         !cells.every(v=>/^(?:[\p{L}_]{1,16}|-?\d{1,12}(?:\.\d+)?)$/u.test(v)))return;
      rows.set(key,cells);
    }
    parsed.push({key:head[0],names:head.slice(1),rows});
  }
  if(parsed.length!==2||parsed[0].key!==parsed[1].key)return;
  const labels=[parsed[0].key,...parsed.flatMap(t=>t.names)];
  const keys=new Set(parsed.flatMap(t=>[...t.rows.keys()]));
  if(keys.size>12||new Set(labels).size!==labels.length||![...keys].some(k=>parsed.every(t=>t.rows.has(k))))return;
  return [labels,...[...keys].sort((a,b)=>Number(a)-Number(b)).map(k=>
    [k,...parsed.flatMap(t=>t.rows.get(k)??t.names.map(()=>'—'))])].map(r=>r.join(' | ')).join('\n');
}
module.exports.alignedRows=alignedRows;
