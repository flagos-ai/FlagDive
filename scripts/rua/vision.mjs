// Custom, step-based visual grounding experiment. No Arena actor or score.
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {loadE4,revision} from './e4.mjs';
import {render,center} from './camera.mjs';
import {localService,locate} from './point.mjs';
import {mixedScenes,prepare,transfer} from './transfer.mjs';
import {model} from '../../FlagDive/solo/realtime.cjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51278'},
  moving:{type:'boolean'},suite:{type:'boolean'},paired:{type:'boolean'},holdout:{type:'boolean'}
}});
if(!/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid port');
const create=await loadE4(values.root);
const transport=localService(+values.port);
const moving=!!values.moving;
if(values.suite&&values.holdout)throw Error('Choose one scene set');
const scenes=values.holdout?mixedScenes:
  values.suite?[[17,2000],[11,2200],[23,2400]]:[[17,2000]];
let total=0,failed=0;
for(const [seed,ticks] of scenes){
  for(const color of values.suite||values.holdout?['blue','red']:['blue']){
    let original,source;
    for(const replay of values.paired?[false,true]:[false]){
      if(replay&&!original)break;
      const game=await create({level:1,seed});
      const row={track:'e4-point-v1',model,seed,ticks,color,moving,replay};
      total++;
      try{
        prepare(game,ticks,moving);
        await transfer({game,color,moving,row,
          camera:()=>render(values.python,create.cameraInput(game)),
          async predict({color,jpeg}){
            row.image=createHash('sha256').update(jpeg,'base64').digest('hex');
            if(!replay){
              source=jpeg;
              original=await locate({color,jpeg},transport);
              return original;
            }
            if(jpeg!==source)throw Error('Replay camera mismatch');
            row.original=original.point;
            return {point:await center(values.python,jpeg,original.point),frames:0};
          }});
        row.ok=true;
      }catch(e){
        row.ok=false;
        row.error=e.message.slice(0,180);
        failed++;
      }finally{game.dispose()}
      console.log(JSON.stringify(row));
    }
  }
}
console.error(JSON.stringify({revision,total,failed}));
if(failed)process.exitCode=1;
