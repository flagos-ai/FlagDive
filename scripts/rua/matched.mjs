// Step-based E4 comparison. Inference and browser I/O do not advance physics.
import {parseArgs} from 'node:util';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {model} from '../../FlagDive/solo/realtime.cjs';
import {render,center,project} from './camera.mjs';
import {e4Driver,loadE4,revision} from './e4.mjs';
import {guiDriver,openPanel} from './panel.mjs';
import {localService,locate} from './point.mjs';
import {prepare,runPick,scoreTransfer} from './transfer.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'},
  suite:{type:'boolean'},replay:{type:'boolean'},raw:{type:'boolean'}
}});
if(values.raw&&!values.replay)throw Error('--raw requires --replay');
if(values.suite&&values.replay)throw Error('Choose --suite or --replay');
const recorded=values.replay?
  JSON.parse(await readFile(new URL('../../docs/rua-matched.json',import.meta.url),'utf8')):null;
if(!/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid port');
const create=await loadE4(values.root),transport=localService(+values.port);
const browser=await openPanel(values.root);
const digest=jpeg=>createHash('sha256').update(jpeg,'base64').digest('hex');
const elapsed=t=>Math.round(performance.now()-t);
const limit=10000;

async function localize(jpeg,color){
  const start=performance.now(),result={calls:1};
  try{
    const {point,frames}=await locate({jpeg,color},transport,200);
    Object.assign(result,{point,frames});
    result.refined=await center(values.python,jpeg,point);
  }catch(e){
    result.error=e.message.slice(0,150);
  }
  return {...result,aim_ms:elapsed(start)};
}

async function pair(seed,ticks,color,moving,mode,first,source){
  const pair={seed,ticks,color,moving,mode,first};
  if(source)pair.replay=values.raw?'raw':'centered';
  let cached;
  for(const arm of [first,first==='gui'?'native':'gui']){
    const game=await create({level:1,seed});
    let panel;
    try{
      prepare(game,ticks,moving,true);
      const jpeg=await render(values.python,create.cameraInput(game));
      pair.image??=digest(jpeg);
      if(pair.image!==digest(jpeg))throw Error('Mismatched initial camera');
      if(arm==='gui')panel=await browser.start(jpeg);
      // Cache the entire first result, including a miss. Never retry one side.
      if(source){
        if(source.image!==pair.image)throw Error('Replay camera mismatch');
        const {point}=source[arm];
        cached={calls:0,point};
        if(!values.raw)cached.refined=await center(values.python,jpeg,point);
      }else if(!cached||mode==='independent')cached=await localize(jpeg,color);
      const row=pair[arm]={...cached,ok:false,commands:0};
      const driver=panel?guiDriver(game,panel):e4Driver(game);
      const start=driver.now(),wall=performance.now();
      const tick=game.tick.bind(game);
      game.tick=()=>{
        if(driver.now()-start>=limit)throw Error('Trial timed out');
        tick();
      };
      const apply=driver.apply;
      driver.apply=(...args)=>{row.commands++;return apply(...args)};
      try{
        if(!row.error){
          const {x,y}=project(values.raw?row.point:row.refined);
          await runPick({game,color,row,driver,aim:async({capture})=>({
            frame:capture(),x:x+(moving?51:0),y
          })});
          row.ok=true;
        }
      }catch(e){
        row.error=e.message.slice(0,150);
      }
      row.ms=driver.now()-start;
      row.execution_wall_ms=elapsed(wall);
      row.events=panel?panel.events:row.commands;
      row.timeout=/timed out|timeout/i.test(row.error??'');
      const verified=scoreTransfer(game,color,row);
      const releases=game.events.filter(e=>e.type==='release');
      row.releases=releases.length;
      row.wrong_release=releases.some(e=>game.items[e.item]?.color!==color||game.settled[e.item]!=='A');
      const passed=verified&&!row.wrong_release&&releases.length===1;
      row.false_completion=row.ok&&!passed;
      row.ok=row.ok&&passed;
    }finally{
      game.dispose();
      await panel?.close();
    }
  }
  return pair;
}

try{
  const scenes=values.suite?[[42,1800],[43,2100],[48,2300]]:[[17,2000]];
  console.error(JSON.stringify({model,revision,chrome:browser.version,limit}));
  if(recorded){
    const raw=values.raw?
      JSON.parse(await readFile(new URL('../../docs/rua-matched-raw.json',import.meta.url),'utf8')):null;
    for(const source of recorded){
      // The raw ablation reuses only the shared proposals.
      if(values.raw&&source.mode!=='shared')continue;
      const {seed,ticks,color,moving,mode,first}=source;
      const row=await pair(seed,ticks,color,moving,mode,first,source);
      console.log(JSON.stringify(row));
      const expected=raw?raw.find(r=>r.image===source.image&&r.color===color&&r.moving===moving):source;
      if(!expected)throw Error('Missing replay reference');
      for(const arm of ['gui','native']){
        for(const key of ['ok','picked','lift','retained','settled','ms','commands','events',
          'releases','wrong_release','timeout','false_completion','error']){
          if(row[arm][key]!==expected[arm][key])throw Error('Replay mismatch: '+arm+' '+key);
        }
      }
    }
  }else for(const mode of values.suite?['shared','independent']:['shared']){
    for(const moving of values.suite?[false,true]:[true]){
      for(const [i,[seed,ticks]] of scenes.entries()){
        for(const color of values.suite?['red','blue']:['red']){
          const first=(i+Number(color==='blue')+Number(moving))%2?'native':'gui';
          const row=await pair(seed,ticks,color,moving,mode,first);
          console.log(JSON.stringify(row));
          if(!row.gui.ok||!row.native.ok)process.exitCode=1;
        }
      }
    }
  }
}finally{await browser.close()}
