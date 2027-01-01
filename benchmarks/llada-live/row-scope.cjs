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
function scoped(dispatch,patch,original,snapshot){
  if(!patch||patch.line>snapshot().length+1)throw Error('Unbound edit');
  let pending=true;
  return async(call,check)=>{
    if(call.name!=='type'){
      if(pending)throw Error('Patch not verified');
      return dispatch(call,check);
    }
    const result=await dispatch(call,check,({line,text})=>{
      if(pending?line!==patch.line||text!==patch.text:
         line!==snapshot().length+1||!original.includes(text))throw Error('Outside edit scope');
    });
    if(result.status!=='saved'||snapshot()[patch.line-1]!==patch.text)throw Error('Unverified change');
    pending=false;
    return result;
  };
}
module.exports={target,scoped};
