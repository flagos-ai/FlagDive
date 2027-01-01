import {parseArgs} from 'node:util';
import {loadE4} from './e4.mjs';
import {localService} from './point.mjs';
import {cases} from './sorting.mjs';
import {runPair} from './pair.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'},
  tts:{type:'string'},recordings:{type:'string'},when:{type:'string'}
}});
if(values.tts&&values.recordings)throw Error('Choose one audio cohort');
if(values.when&&!Object.hasOwn(cases,values.when))throw Error('Unknown phase');
if(!/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid port');
const dir=values.tts||values.recordings;
const cohort=values.tts?'synthetic-speech':values.recordings?'recorded':'events';
const transport=localService(+values.port);
const create=await loadE4(values.root);
for(const when of values.when?[values.when]:Object.keys(cases)){
  const row={cohort,when,seed:17};
  try{
    await runPair({create,transport,python:values.python,dir,when,row});
  }catch(e){
    if(row.ok!==false)throw e;
    if(!dir)console.error(e.stack?.slice(0,450));
    process.exitCode=1;
  }
  console.log(JSON.stringify(row));
}
