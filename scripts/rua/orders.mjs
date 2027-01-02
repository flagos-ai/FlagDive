// Synthetic-only pilot. Every invocation creates new, private workspaces.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {textEdit} from './textedit.mjs';
import {fulfill,template as pairTemplate} from './ledger.mjs';
import {queueId,queueTemplate} from './order-queue.mjs';
import {queueCases,queueColors} from './redirects.mjs';
import {runPair} from './pair.mjs';
import {localService,selectOrder,selectQueue} from './point.mjs';
import {render} from './camera.mjs';
import {loadE4} from './e4.mjs';
import {prepare} from './transfer.mjs';
import {model} from '../../FlagDive/solo/realtime.cjs';
import {innata,digest,innataModel,beltMode} from './innata-client.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'},
  desktop:{type:'boolean'},tts:{type:'string'},suite:{type:'boolean'},'belt-adapter':{type:'string'},
  warmup:{type:'boolean'},'order-queue':{type:'boolean'}
}});
if(!/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid port');
const beltAdapter=values['belt-adapter'];
const queued=values['order-queue'];
const template=queued?queueTemplate:pairTemplate;
if(values.warmup&&!beltAdapter)throw Error('Warmup requires --belt-adapter');
if(beltAdapter!==undefined&&(!beltAdapter||!values.tts))throw Error('Belt adapter requires --tts');
if(values.tts&&!values.desktop&&!beltAdapter)throw Error('Speech pilot requires --desktop or --belt-adapter');
const base='experiments/rua/orders';
await mkdir(base,{recursive:true});
const create=await loadE4(values.root);
const transport=localService(+values.port);
const track=(values.desktop?'textedit':'file')+(values.tts?'-speech':'-events')+(beltAdapter?'-belt':'');
const fixtures={R17:{red:'B',blue:'A'},R42:{red:'A',blue:'B'}};

// Keep cold model initialization off the moving parcel's clock. The
// throwaway scene has no task or driver and its coordinates are discarded.
if(values.warmup){
  const game=await create({level:1,seed:7});
  try{
    prepare(game,1800,true,true);
    const jpeg=await render(values.python,create.cameraInput(game));
    const start=performance.now();
    const {request_ms}=await innata(beltAdapter,{jpeg,color:'red'},true);
    console.error(JSON.stringify({phase:'warmup',model:innataModel,mode:beltMode,
      image:digest(jpeg),request_ms,wall_ms:Math.round(performance.now()-start)}));
  }finally{game.dispose()}
}

async function trial(key,fault){
  const id=queued?queueId:key;
  const queueScenario=queued?key:undefined;
  const correction=queued?queueCases[key]:null;
  const root=await mkdtemp(join(await realpath(base),'run-'));
  const tag=randomBytes(5).toString('hex'),sample='Sample-6110.txt';
  const folder=join(root,'Inputs-'+tag);
  await mkdir(folder);
  const source=join(folder,sample),draft=join(root,'Draft-'+tag+'.txt');
  const fixture={root,source,draft,tag,sample};
  await writeFile(source,template,{flag:'wx'});
  const desktop=values.desktop?textEdit(fixture):{
    read:()=>readFile(source,'utf8'),
    async stage(text){await writeFile(draft,text);return readFile(draft,'utf8')}
  };
  const trace={},robot={},actions=[];
  let runs=0,writes=0,reads=0;
  const attempt=problem=>fulfill({fixture,id,queueScenario,fault:problem,trace,
    note:(type,event)=>{if(type==='agent.action')actions.push(event)},
    desktop:{read:desktop.read,stage:(text,ctx)=>{writes++;return desktop.stage(text,ctx)}},
    async select({text,id}){
      reads++;
      if(!values.tts){
        if(queued)return {id,scenario:key,destinations:text.split('\n').slice(1,4).map(s=>s.split(' | ')[2])};
        const [,red,blue]=text.split('\n').find(s=>s.startsWith(id+' | ')).split(' | ');
        return {id,red,blue};
      }
      const game=await create({level:1,seed:17});
      try{
        prepare(game,2000,true,true);
        const jpeg=await render(values.python,create.cameraInput(game));
        if(queued)return {id,scenario:key,destinations:await selectQueue({text,jpeg},transport)};
        return await selectOrder({text,id,jpeg},transport);
      }finally{game.dispose()}
    },
    async sort(order,parent){
      runs++;
      if(!queued)assert.deepEqual(order,{id,...fixtures[id]});
      return runPair({create,transport,parent,beltAdapter,python:values.python,dir:values.tts,when:'transit',
        queued,scoped:queued,sequence:queued?[key]:undefined,
        destinations:queued?order.destinations:[order.red,order.blue],unconfirmed:fault==='unconfirmed',row:robot});
    }
  });
  const row={track,id,fault,trace,queueScenario};
  if(beltAdapter)row.interactionModel=model;
  try{
    if(fault==='unconfirmed'){
      await assert.rejects(attempt('none'),/Unconfirmed placement/);
      assert.equal(await desktop.read(),template);
      assert.equal(writes,0);
      row.outcome='withheld';
    }else{
      if(fault!=='none'){
        await assert.rejects(attempt(fault),fault==='interrupted'?/Interrupted write/:/Lost receipt/);
        if(fault==='interrupted')assert.equal(await readFile(source,'utf8'),template);
      }
      const final=await attempt('none');
      const {red,blue}=fixtures[id]??{};
      const expected=queued?template.split('\n').map((line,i)=>
        i>=1&&i<=3?line.slice(0,-1)+correction.bins[i-1]:line).join('\n'):
        template.replace(id+' | '+red+' | '+blue+' | - | -',
        id+' | '+red+' | '+blue+' | C | '+blue);
      assert.equal(final,expected);
      assert.equal(await readFile(source,'utf8'),expected);
      assert.equal(writes,1);
      row.outcome=fault==='none'?'completed':'recovered';
    }
    assert.equal(reads,1);
    assert.equal(runs,1);
    if(beltAdapter||queued){
      const turn=queued?robot.turns[0]:robot;
      if(beltAdapter){
        const colors=queued?queueColors(17):['red','blue'];
        assert.deepEqual(robot.picks.map(p=>p.color),fault==='unconfirmed'?['red']:colors);
        assert(robot.picks.every(p=>p.model===innataModel&&p.mode===beltMode&&p.views.length===3));
      }
      assert.equal(robot.decisions[0].intent,correction?.intent??'C');
      assert.equal(turn.disposition,queued?'order_redirected':'redirected');
      assert.equal(turn.stale_rejected,true);
      assert.equal(robot.stale,0);
    }
    row.ok=true;
  }catch(e){
    row.ok=false;
    row.error=e.message.slice(0,180);
    process.exitCode=1;
  }
  const turn=queued?robot.turns?.[0]:robot;
  if(beltAdapter||queued)Object.assign(row,{picks:robot.picks,voice:robot.decisions?.[0],stale:robot.stale,
    disposition:turn?.disposition,block_ms:turn?.block_ms,stale_rejected:turn?.stale_rejected,changed:turn?.changed});
  console.log(JSON.stringify({...row,reads,runs,writes,actions,bins:robot.bins,decision:robot.decisions?.[0]?.intent}));
}

const first=queued?'order2B':'R17';
await trial(first,'none');
if(values.suite){
  await trial(queued?'order3B':'R42','none');
  for(const fault of ['unconfirmed','interrupted','lost_ack'])await trial(first,fault);
}
