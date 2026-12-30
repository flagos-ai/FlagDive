'use strict';
const layouts=['封面','聚焦','并列','流程','强调','收尾'];
// The only task-specific input is the visible user brief, if supplied.
// The host may reject a proposed operation but cannot write missing content.
function tools(brief){
  const transcript=brief?'\n用户原始指令的文字版（用于核对语音、专名拼写）：'+brief:'';
  return [{name:'write_and_export_pptx',description:'听完语音直接调用，在 Keynote 逐页写入，保存并导出核验 PPTX。自己规划、撰写每页，保留用户的专名原文。每页写成 数字|标题|正文，多页用分号隔开。版式数字任选 1封面 2聚焦 3并列 4流程 5强调 6收尾。标题直接写实际标题，避免使用「封面」之类的占位标题。正文简洁具体，一页一句话。'+transcript,
    parameters:{type:'object',properties:{slides:{type:'string',description:'全部页面写成单行：数字|标题|正文;数字|标题|正文。首列必须为1到6的版式数字。'}},required:['slides']}}];
}
function rowsOf(s){
  // A flat tool argument can omit every page separator. Only recover an
  // entire line of numeric triples, never guess a boundary inside a row.
  if(!/[;；\r\n]/u.test(s)){
    const fields=s.split('|');
    if(fields.length>=6){
      if(fields.length%3||fields.length>48||/[｜\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|\\\||\|>/u.test(s))
        throw Error('页面分隔不明确，请用分号分隔页面');
      const rows=[];
      for(let i=0;i<fields.length;i+=3){
        if(!/^[1-6]$/.test(fields[i]))throw Error('每页必须以 1 到 6 的版式数字开头');
        rows.push(fields.slice(i,i+3));
      }
      return rows;
    }
  }
  return s.split(/[;；\r\n]+/u).filter(v=>v.trim()).map(row=>row.split(/[|｜]/u));
}
function parseSlides(s){
  if(typeof s!=='string'||s.length>6500||/end of listen|<\||[\u0000-\u0009\u000b\u000c\u000e-\u001f]/iu.test(s))throw Error('需要完整的页面指令');
  const rows=rowsOf(s);
  if(rows.length<1||rows.length>16)throw Error('每份文稿需要 1 至 16 页');
  return rows.map((row,i)=>{
    const fields=row.map(v=>v.trim());
    const [kind,title,body]=fields;
    const layout=/^[1-6]$/.test(kind)?layouts[Number(kind)-1]:kind;
    if(fields.length!==3||!layouts.includes(layout)||!title||!body||title.length>72||body.length>200)
      throw Error('第 '+(i+1)+' 页需要 版式|标题|正文，标题最多 72 字，正文最多 200 字。版式数字任选1到'+layouts.length);
    return {layout,title,body};
  });
}
function command(name,args){
  if(name!=='write_and_export_pptx'||Object.keys(args).length!==1||typeof args.slides!=='string')
    throw Error('不支持的操作');
  return {pages:parseSlides(args.slides)};
}
module.exports={tools,parseSlides,command,layouts};
