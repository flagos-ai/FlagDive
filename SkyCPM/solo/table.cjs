'use strict';
const path=require('node:path');
const {execFile}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {QuickActions,quickTools}=require('./early.cjs');
const {RowCheck,rowTag}=require('./guarded.cjs');

function tableTools(){
  const tools=quickTools();
  tools[0]={name:'save_table',
    description:'读取表格并保存到文档。请直接传入用户说的完整行号。自动按用户原话选择列和分隔符，切回文本编辑替换全文并按 Command S 保存。',
    parameters:{type:'object',properties:{row:{type:'string',description:'完整行号，包含字母和数字。'}},required:['row']}};
  return tools;
}
const compact=text=>text.normalize('NFKC').replace(/\s/g,'');
function fromCells(cells,tag,spoken){
  if(!tag||!Array.isArray(cells))return null;
  const labels=cells.filter(c=>compact(c.text).toUpperCase()===tag);
  if(labels.length!==1)return null;
  const label=labels[0];
  const slots=cells.filter(c=>Math.abs(c.y-label.y)<.025&&c.x>label.x+.04);
  const above=cells.filter(c=>Math.abs(c.x-label.x)<.048&&c.y<label.y-.025);
  // The header is the nearest non-row label in the first column. Match the
  // other headers against the real spoken request, never a known fixture.
  const anchor=above.filter(c=>!/^[A-Z]\s*\d+$/i.test(compact(c.text))).sort((a,b)=>b.y-a.y)[0];
  if(!anchor||!slots.length)return null;
  const headings=cells.filter(c=>Math.abs(c.y-anchor.y)<.025&&c.x>label.x+.04);
  const fields=headings.filter(c=>compact(c.text)&&spoken.includes(compact(c.text)))
    .sort((a,b)=>spoken.indexOf(compact(a.text))-spoken.indexOf(compact(b.text)));
  if(!fields.length||new Set(fields.map(c=>c.text)).size!==fields.length)return null;
  const values=[];
  for(const f of fields){
    const near=slots.filter(c=>Math.abs(c.x-f.x)<.064);
    if(near.length!==1||near[0].confidence<.45)return null;
    values.push(near[0].text.trim());
  }
  const sep=[[/短横|横杠|横线|连字符|连接号/,'-'],[/逗号/,','],[/空格/,' '],[/斜杠/,'/']].filter(([re])=>re.test(spoken));
  if(values.length>1&&sep.length!==1)return null;
  return {text:values.join(sep[0]?.[1]??''),columns:fields.map(f=>f.text)};
}
function recognize(executable,image){
  return new Promise((resolve,reject)=>{
    const child=execFile(executable,[],{encoding:'utf8',maxBuffer:256*1024,timeout:7000},
      (error,out)=>{
        if(error)return reject(Error('local vision unavailable'));
        try{resolve(JSON.parse(out))}catch{reject(Error('invalid vision response'))}
      });
    child.stdin.on('error',()=>{});child.stdin.end(Buffer.from(image,'base64'));
  });
}

class TableActions extends QuickActions {
  get previewPrompt(){return '预览已在前台。请调用 save_table，传入用户口述的完整行号，工具会核对表格并保存。'}
  constructor(opts){
    super(opts);
    this.reader=path.join(path.dirname(opts.binary),'read-rows');
    this.spoken='';this.reply='';this.observations=[];this.rowCheck=new RowCheck();
  }
  hypothesis(text,end){
    this.spoken=compact(text).slice(0,512);
    this.rowCheck.observe(text,end);
  }
  shown(f){
    super.shown(f);
    if(!this.allowed.includes('Preview')||f.app!=='Preview'||this.observations.length>=2||this.reading||this.readError)return;
    if(f.rtc)return; // WindowStream runs Vision directly on the approved pixel buffer.
    this.reading=true;
    recognize(this.reader,f.png).then(cells=>{
      this.observations.push({cells,id:f.id});
    },()=>{this.readError=true}).finally(()=>{this.reading=false});
  }
  observed({id,cells}){
    if(!this.allowed.includes('Preview')||this.observations.length>=2||
       !Number.isInteger(id)||this.observations.some(x=>x.id===id)||!Array.isArray(cells))return;
    this.observations.push({id,cells});
  }
  async call(name,args,signal){
    if(name!=='save_table')return super.call(name,args,signal);
    this.signal=signal;this.check();
    const reject=message=>({ok:false,message});
    if(this.written||this.saved||++this.count>8||!this.canWrite()||!this.allowed.includes('Preview')||
       typeof args.row!=='string'||!args.row.trim()||args.row.length>32||Object.keys(args).length!==1)
      return reject('请听完用户指令并提供表格选择范围。');
    if(!this.seenSource)await this.focus('Preview',true);
    await this.current('Preview');
    const start=performance.now();
    // A model can speak a row reference just after emitting the function.
    while(this.observations.length<2||(!this.rowCheck.stable&&!rowTag(args.row)&&
          !rowTag(this.reply)&&performance.now()-start<1600)){
      this.check();if(performance.now()-start>4000)break;
      await delay(60);
    }
    const user=this.rowCheck.stable?this.rowCheck.tag:null;
    const model=rowTag(args.row),said=rowTag(this.reply);
    const tag=user||model||said;
    if(!tag||(!user&&model&&said&&model!==said))return reject('请核实用户要求的完整行号。');
    const results=this.observations.map(o=>fromCells(o.cells,tag,this.spoken));
    this.note('table_selection',{origin:user?'local_speech':model?'tool':'spoken_reply',
      tag,model_tag:model,rows_checked:results.length,frames:this.observations.map(o=>o.id)});
    if(results.length!==2||!results[0]||JSON.stringify(results[0])!==JSON.stringify(results[1]))
      return reject('画面或列标题不能可靠核对，尚未保存。');
    await this.current('Preview');
    this.note('cells_verified',results[0]);
    return this.save(results[0].text);
  }
}
module.exports={TableActions,fromCells,tableTools};
