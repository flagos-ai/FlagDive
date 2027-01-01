'use strict';
// Veto-only scope for plain text line edits. No document content is produced
// here. Venus must still choose each operation and its exact arguments.
function target(label){
  const text=label.normalize('NFKC');
  if(/[?？]|取消|暂缓|暂停|等待|停止|先别|终止|不要继续|不要再写|删除|另外|如果|表格|新建|发送|导出|打开|关闭|插入|不要改成|不要换成|别改成/u.test(text))return;
  const refs=[...text.matchAll(/第\s*([一二三四五六七八九十]|\d{1,3})\s*行/gu)];
  if(refs.length!==1)return;
  const [ref]=refs;
  const line=Number(ref[1])||'〇一二三四五六七八九十'.indexOf(ref[1]);
  const claim=text.slice(ref.index+ref[0].length).match(/^(?:的)?(?:内容|文字|文本)?\s*(?:更改为|修改为|修改成|更新为|替换为|替换成|改为|改成|换成|换为|设为|设置为|写成|写为)\s*["“「]?([^",。;!」”\n]+)["”」]?(?:[,。;!]|$)/u);
  if(!claim||line<1||line>128||!claim[1].trim())return;
  return {line,text:claim[1].trim()};
}
// An unambiguous ordered list is an additional veto, never a source of
// actions. Keep positions stable when a model treats replacement as insertion.
function order(original){
  const lists=[...original.matchAll(/依次(?:是|为|填入|填写|输入|写入|写|填)?[：:]?\s*([^，。；;！？\n]+)/gu)];
  if(lists.length!==1)return;
  const parts=lists[0][1].replace(/[一二三四五六七八九十\d]+(?:种|项|个|条|行)[\p{Script=Han}]*$/u,'').split('、').map(x=>x.trim());
  if(parts.length>=2&&parts.every(v=>v&&v.length<=128))return parts;
}
function scoped(dispatch,patch,original,snapshot,ordered=false,restoring=false){
  const items=ordered&&order(original);
  if(items&&patch?.line>items.length)throw Error('Outside original list');
  function supported(line,text){
    if(!items)return original.includes(text);
    const item=items[line-1];
    if(!item)return false;
    if(item===text)return true;
    // An abbreviated list may share a unit present in both delegations.
    // Never add that unit locally. Only validate what Venus sent.
    const unit=text.slice(item.length);
    return !restoring&&items.every(x=>x.length===1)&&text.startsWith(item)&&unit.length===1&&
      original.includes(unit)&&patch.text.endsWith(unit);
  }
  if(restoring){
    const saved=snapshot();
    if(patch||!items||!saved.length||saved.length>=items.length||saved.some((v,i)=>v!==items[i]))
      throw Error('Unbound saved prefix');
  }else if(!patch||patch.line>snapshot().length+1)throw Error('Unbound edit');
  let pending=!restoring;
  function accepts({name,args}){
    if(name==='finish')return !pending&&(!items||snapshot().length===items.length);
    if(name!=='type'||!Number.isInteger(args?.line)||typeof args.text!=='string')return false;
    return pending?args.line===patch.line&&args.text===patch.text:
      args.line===snapshot().length+1&&supported(args.line,args.text);
  }
  async function guarded(call,check){
    if(call.name!=='type'){
      if(!accepts(call))throw Error('Patch not verified');
      return dispatch(call,check);
    }
    const result=await dispatch(call,check,({line,text})=>{
      if(!accepts({name:'type',args:{line,text}}))throw Error('Outside edit scope');
    });
    if(result.status!=='saved'||snapshot()[call.args.line-1]!==call.args.text)throw Error('Unverified change');
    pending=false;
    return result;
  }
  // The same predicate can reject a draft before Pi. Recheck inside Pi on commit.
  return Object.assign(guarded,{accepts});
}
// Reformat the original closed delegation only. Never apply patches, mark
// positions as completed, or consult a reference document for this memory.
function indexedSource(original){
  const items=order(original);
  return items?.map((value,i)=>({position:i+1,value}));
}
module.exports={target,scoped,indexedSource};
