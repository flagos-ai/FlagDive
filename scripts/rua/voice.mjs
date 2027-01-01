import {parseArgs} from 'node:util';
import {loadE4} from './e4.mjs';
import {localService} from './point.mjs';
import {cases} from './sorting.mjs';
import {runPair} from './pair.mjs';
import {scenes,redirects} from './redirects.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'},
  tts:{type:'string'},recordings:{type:'string'},when:{type:'string'},skills:{type:'boolean'},
  redirects:{type:'boolean'}
}});
if(values.redirects&&(values.when||values.recordings))throw Error('Use --redirects with events or --tts only');
if(values.tts&&values.recordings)throw Error('Choose one audio cohort');
if(values.when&&!Object.hasOwn(cases,values.when))throw Error('Unknown phase');
if(!/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid port');
const dir=values.tts||values.recordings;
const cohort=values.tts?'synthetic-speech':values.recordings?'recorded':'events';
const transport=localService(+values.port);
const create=await loadE4(values.root);
const trials=values.redirects?scenes.flatMap(([seed,ticks])=>
  Object.entries(redirects).map(([scenario,sequence])=>({seed,ticks,scenario,sequence,when:'transit'}))):
  (values.when?[values.when]:Object.keys(cases)).map(when=>({when,seed:17,ticks:2000}));
for(const {when,seed,ticks,scenario,sequence} of trials){
  const row={cohort,when,seed};
  const skills=values.skills||values.redirects;
  if(skills)row.policy='skills';
  if(sequence)Object.assign(row,{ticks,scenario,turns:[]});
  try{
    const evidence=await runPair({create,transport,python:values.python,dir,when,row,skills,seed,ticks,sequence});
    if(sequence)row.evidence=evidence;
  }catch(e){
    if(row.ok!==false)throw e;
    if(!dir)console.error(e.stack?.slice(0,450));
    process.exitCode=1;
  }
  console.log(JSON.stringify(row));
}
