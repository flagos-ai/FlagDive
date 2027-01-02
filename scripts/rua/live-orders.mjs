// Opt-in real-time E4 runner. Only RGB images and measured arm state cross
// the proposal boundary. Simulator events belong to the independent judge.
import {parseArgs} from 'node:util';
import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {wavPCM} from '../../FlagDive/solo/presentation.cjs';
import {listen} from './listen.mjs';
import {loadE4,e4Driver} from './e4.mjs';
import {openCamera,center} from './camera.mjs';
import {realClock} from './clock.mjs';
import {prepare} from './transfer.mjs';
import {localService,proposeAction} from './point.mjs';
import {manifest,runOrders} from './order-planner.mjs';
import {queueColors,scenes} from './redirects.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'},
  seed:{type:'string',default:'17'},orders:{type:'string'},redirect:{type:'string'},
  'delay-ms':{type:'string',default:'0'},unconfirmed:{type:'boolean'},voice:{type:'string'}
}});
const seed=Number(values.seed),delay=Number(values['delay-ms']);
const ticks=scenes.find(s=>s[0]===seed)?.[1];
if(!ticks||!Number.isInteger(delay)||delay<0||delay>5000||
   !/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid E4 settings');
const colors=queueColors(seed);
const orders=values.orders===undefined?
  colors.map((color,i)=>({id:i+1,color,bin:['A','A','C'][i]})):JSON.parse(values.orders);
if(manifest(orders).some(o=>colors[o.item]!==o.color))throw Error('Manifest does not match arrival colors');
const redirect=values.redirect?.match(/^(\d+):([ABC])$/);
if(values.redirect!==undefined&&(!redirect||!orders.some(o=>o.id===+redirect[1])))
  throw Error('Invalid redirect');
if(values.voice!==undefined&&(!values.voice||redirect))throw Error('Choose a single correction source');
const pcm=values.voice?wavPCM(await readFile(values.voice)):null;
if(pcm&&(!pcm.length||pcm.length>32000*8))throw Error('Expected up to eight seconds of speech');
const transport=localService(+values.port);
const create=await loadE4(values.root);
const game=await create({level:1,seed});
const row={seed,ticks,orders,delay,unconfirmed:!!values.unconfirmed,calls:0,ok:false};
let camera,clock;
try{
  prepare(game,ticks,true,true);
  game.cfg={...game.cfg,interval:60};
  camera=await openCamera(values.python,create.cameraInput(game));
  clock=realClock(game);
  const driver=e4Driver(game,undefined,clock);
  let delayed=false,redirected=false;
  await runOrders({orders,driver,clock,row,
    async tick(){
      await clock.beforeTick();
      if(game.report)throw Error('Simulation ended');
      game.tick();
    },
    camera:()=>camera.capture(game.data.qpos),
    center:(...args)=>center(values.python,...args),
    async gripView(frame,color){
      const jpeg=await camera.gripView(game.data.qpos,frame.tip_mm);
      const point=await center(values.python,jpeg,{x:500,y:500},false,color);
      return {jpeg,point};
    },
    async propose(input){
      row.calls++;
      const result=await proposeAction(input,transport);
      if(delay&&!delayed&&result.name==='pick'){
        delayed=true;
        await sleep(delay);
      }
      return result;
    },
    async onLift({revision,pending}){
      if(pcm&&!redirected){
        redirected=true;
        row.calls++;
        row.voice=await listen({jpeg:await camera.capture(game.data.qpos),pcm,
          orderNumbers:pending.map(o=>o.id)},transport);
        const match=/^order([1-9]\d*):([ABC])$/.exec(row.voice.intent);
        if(!match)throw Error('No authorized spoken redirect');
        return {id:Number(match[1]),bin:match[2],revision};
      }
      if(redirect&&!redirected){
        redirected=true;
        return {id:+redirect[1],bin:redirect[2],revision};
      }
    },
    verify(receipt,previous){
      if(values.unconfirmed)return false;
      const all=[...previous,receipt];
      const events=game.events.filter(e=>['lift','release'].includes(e.type)||e.type==='grip'&&!e.closed);
      return !game.closed&&game.held===null&&events.length===all.length*3&&
        all.every(({item,color,bin},i)=>{
          const [lift,open,release]=events.slice(i*3,i*3+3);
          return lift.type==='lift'&&lift.item===item&&open.type==='grip'&&
            release.type==='release'&&release.item===item&&game.items[item].color===color&&game.settled[item]===bin;
        });
    }
  });
  row.ok=row.status==='complete'&&row.verified.length===orders.length;
}catch(error){
  row.error=error.message.slice(0,160);
  process.exitCode=1;
}finally{
  row.elapsed_ms=clock?.elapsed();
  row.releases=game.events.filter(e=>e.type==='release').map(e=>e.item);
  camera?.close();
  game.dispose();
  console.log(JSON.stringify(row));
}
