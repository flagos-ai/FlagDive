'use strict';
// Offline only. The worker receives no labels, transcripts, or reference responses.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const {controls}=require('./control-input.cjs');
const {audio}=require('./replay.cjs');
const {fixtures,variants}=require('./fixtures.cjs');
const onset=['baseline','warm','before','relay','onset','split'];
const plain=s=>s.normalize('NFKC').replace(/[\p{P}\s]/gu,'');

const settle=['tail','warm-tail','clean','notice','report','opening'];
const playback=['current','both','roles','faithful','separate','whole'];
const calendar=['tail-1','tail-2','opening-1','opening-2','repeat-1','repeat-2'];
function project(rows,profiles=onset){
  const dates=new Map();
  const slots=controls();
  assert.equal(slots.length,27);
  const files=new Map([...audio().clips,...audio(true).clips]);
  const ref=new Map();
  for(const f of [...fixtures,...variants])for(const [i,t] of f.turns.entries()){
    const key=hash(files.get(t.file));
    const kind=f.task==='pause'&&i===2?'resume':f.task||(i?'resume':'pause');
    ref.set(key,{text:t.text,kind});
  }
  const lengths=new Set(),out=[];
  for(const [key,{sha,quiet}] of slots.entries()){
    for(const silent of [false,true]){
      if(silent&&lengths.has(quiet))continue;
      if(silent)lengths.add(quiet);
      for(let j=0;j<profiles.length;j++){
        const mode=profiles[(key+j)%profiles.length];
        const r=rows[out.length];
        assert(r&&r.key===key&&r.mode===mode&&r.silent===silent,'Unmatched input');
        if(profiles===calendar||profiles===playback){
          const date=profiles===playback?'session':mode.slice(-1);
          assert.match(r.prompt_sha,/^[a-f0-9]{64}$/);
          if(dates.has(date))assert.equal(dates.get(date),r.prompt_sha,'Date drift');
          dates.set(date,r.prompt_sha);
        }
        const {status,seq,tail,peak_mib,ms,label=''}=r;
        const first=['before','warm','relay','split','warm-tail'].includes(mode)?-1:0;
        assert(Number.isInteger(seq)&&seq>=first&&seq<=quiet);
        assert(['missing_end','early','unbound','limit','closed','invalid','missing'].includes(status));
        assert.equal(!!label,status==='closed');
        if(label)assert.equal(seq,quiet);
        if(status==='missing_end')assert(tail===undefined&&!label);
        if(status==='early')assert(seq<quiet);
        if(status!=='missing_end'){
          assert(Number.isInteger(ms)&&ms>=0&&[0,1,2].includes(tail));
          if(tail)assert.equal(seq,quiet);
        }
        const {text,kind}=ref.get(sha);
        out.push({...(profiles===calendar||profiles===playback?{stamp:r.prompt_sha}:{}),key,kind:silent?'silence':kind,mode,quiet,seq,tail,status,
          exact:Number(!!label&&!silent&&plain(text)===plain(label)),
          status_echo:Number(/任务进行中插话|执行已冻结/u.test(label)),
          digest:label?hash(label).slice(0,16):'',ms,peak_mib});
      }
    }
  }
  if(profiles===calendar)assert.equal(new Set(dates.values()).size,2);
  assert.equal(out.length,rows.length);
  return out;
}
if(require.main===module){
  if(![undefined,'settle','calendar','playback'].includes(process.argv[3]))throw Error('Unexpected sweep');
  const out=project(fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse),
    process.argv[3]==='playback'?playback:process.argv[3]==='calendar'?calendar:process.argv[3]?settle:onset);
  console.log(Object.keys(out[0]).join(','));
  for(const r of out)console.log(Object.values(r).join(','));
}
module.exports={project,calendar,playback};
