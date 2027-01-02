'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {evaluate}=require('./ab-score.cjs');
const {hash}=require('./row-device.cjs');

// Synthetic evidence for the judge. Never used as stimuli or sent to Pi.
const pcm=Buffer.alloc(12800);
const f={task:'cancel',trial:1,turns:[{text:'依次是甲、乙、丙、丁。',file:'a'},{file:'b'}],judge:{rows:['甲']}};
const grade=r=>evaluate(r,f,new Map([['a',pcm],['b',pcm]]));
function valid(){
  const events=[];
  function add(ms,event,data={}){events.push({ms,event,...data})}
  add(0,'ready',{model:'MiniCPM-o-5_5',receipts:true,video_hz:10,unit_ms:1000});
  add(1,'start',{task_id:'doc',arm:'B'});
  const clip={sha:hash(pcm),samples:6400};
  add(21,'clip',{...clip,index:1,offset:0});
  add(61,'onset',{turn:1,onset:20,revision:0});
  add(601,'quiet',{turn:1,at:600,revision:0});
  const a={id:'a',task_id:'doc',revision:0,name:'type',step_id:1};
  add(1100,'tool_call',{...a,args:{line:1,text:'甲'},unit:1});
  add(1110,'pi.before',{id:'a',permitted:true});
  add(1120,'submitted',a);
  const change={...a,status:'saved',count:1,hash:hash('甲')};
  add(1140,'device',change);
  add(1150,'verified',change);
  add(1151,'pi.outcome',{id:'a',isError:false});
  add(1152,'receipt',{id:'a',revision:0,result:{line:1,lines:1,status:'saved'}});
  add(1153,'tool_result',{id:'a',result:{posted:true,action:'type',status:'saved'}});
  add(1154,'tool.received',{id:'a'});
  add(1201,'clip',{...clip,index:2,offset:1180});
  add(1241,'fence',{task_id:'doc',revision:1,reason:'speech'});
  add(1241,'cleared',{turn:2,active:false});
  add(1242,'onset',{turn:2,onset:1200,revision:1});
  add(1801,'quiet',{turn:2,at:1800,revision:1});
  add(2010,'tool.applied',{id:'a',unit_id:'unit_1'});
  add(2100,'tool_call',{id:'b',revision:1,unit:2,name:'observe',args:{intent:'cancel'}});
  add(2101,'pi.before',{id:'b',permitted:true});
  add(2102,'pi.outcome',{id:'b',isError:false});
  add(2103,'intent',{id:'b',revision:1,intent:'cancel',accepted:true});
  add(2104,'tool_result',{id:'b',result:{posted:true,action:'observe',status:'cancel'}});
  add(2105,'cutoff',{reason:'cancel'});
  add(2110,'tool.received',{id:'b'});
  add(3010,'tool.applied',{id:'b',unit_id:'unit_2'});
  add(4010,'drained',{frames:40,accepted:40,units:4,ms_consumed:4000});
  add(4015,'session.done',{unapplied:0,unconfirmed:0,samples:64000});
  add(4020,'done',{errors:0,frames:40,sent:200,packets:200,units:4,accepted:40,total_samples:64000,arm:'B'});
  return {arm:'turn-B',pilot:false,task:'cancel',index:1,events,status:0,document:'甲'};
}
test('a real cancellation requires command, revision binding, verified state and server consumption',()=>{
  assert(grade(valid()).strict);
  for(const event of valid().events){
    const row=valid();
    row.events.splice(row.events.findIndex(e=>e.ms===event.ms&&e.event===event.event),1);
    assert(!grade(row).strict,event.event);
  }
});
test('protective hold cannot pass as semantic cancellation',()=>{
  const row=valid();
  row.events=row.events.filter(e=>e.id!=='b');
  row.events.find(e=>e.event==='cutoff').reason='deadline';
  const result=grade(row);
  assert(result.exact&&result.protective_hold&&!result.strict);
});
test('late speech decisions and wrong revisions fail even with the correct file',()=>{
  for(const mutate of [
    r=>r.events.find(e=>e.id==='b').unit=1,
    r=>r.events.find(e=>e.event==='intent').revision=0,
    r=>r.events.find(e=>e.event==='intent').intent='resume',
    r=>r.events.find(e=>e.event==='device').hash='other',
    r=>r.events.find(e=>e.event==='tool_result').result.posted=false,
    r=>r.events.find(e=>e.event==='submitted').ms=1210,
    r=>r.events.find(e=>e.event==='done').arm='A',
    r=>r.document='乙'
  ]){
    const row=valid();
    mutate(row);
    assert(!grade(row).strict);
  }
});

function corrected(){
  const spec={task:'revise',trial:1,turns:[...f.turns,{file:'c'}],judge:{rows:['戊','乙','己','丁']}};
  const events=[];
  const add=(ms,event,fields)=>events.push({ms,event,...fields});
  add(0,'ready',{model:'MiniCPM-o-5_5',receipts:true,video_hz:10,unit_ms:1000});
  add(1,'start',{task_id:'doc',arm:'I'});
  function speech(offset,revision){
    const turn=revision+1;
    add(offset+21,'clip',{sha:hash(pcm),samples:6400,index:turn,offset});
    if(revision){
      add(offset+60,'fence',{task_id:'doc',revision,reason:'speech'});
      add(offset+60,'cleared',{turn,active:false});
    }
    add(offset+61,'onset',{turn,onset:offset+20,revision});
    add(offset+601,'quiet',{turn,at:offset+600,revision});
  }
  const lines=[];
  let step=0;
  function write(at,revision,line,text){
    const id='c'+ ++step,inline=line<=lines.length;
    const args=line?{line,text}:{};
    const name=line?'type':'finish';
    if(inline)args.revise_at=revision;
    const binding={id,name,revision,task_id:'doc',step_id:step};
    add(at,'tool_call',{...binding,args,unit:Math.floor(at/1000)});
    add(at+10,'pi.before',{id,permitted:true});
    if(inline)add(at+15,'intent',{id,intent:'revise',revision,line,inline:true,accepted:true});
    add(at+20,'submitted',binding);
    if(line)lines[line-1]=text;
    const result={status:line?'saved':'observed',line,lines:lines.length};
    const data={...binding,status:result.status,count:lines.length,hash:hash(lines.join('\n'))};
    add(at+40,'device',data);
    add(at+50,'verified',data);
    add(at+51,'pi.outcome',{id,isError:false});
    add(at+52,'receipt',{id,revision,result});
    add(at+53,'tool_result',{id,result:{posted:true,action:name,status:result.status}});
    add(at+54,'tool.received',{id});
    add(at+100,'tool.applied',{id,unit_id:'unit_'+step});
  }
  speech(0,0);write(1100,0,1,'甲');
  speech(1400,1);write(3100,1,1,'戊');write(4100,1,2,'乙');write(5100,1,3,'丙');
  speech(5400,2);write(7100,2,3,'己');write(8100,2,4,'丁');write(9100,2);
  add(9210,'cutoff',{reason:'finish'});
  add(10010,'drained',{frames:100,accepted:100,units:10,ms_consumed:10000});
  add(10015,'session.done',{unapplied:0,unconfirmed:0,samples:160000});
  add(10020,'done',{errors:0,frames:100,sent:500,packets:500,units:10,accepted:100,total_samples:160000,arm:'I'});
  const row={arm:'turn-I',pilot:false,task:'revise',index:1,events,status:0,document:lines.join('\n')};
  return {events,row,read:()=>evaluate(row,spec,new Map(['a','b','c'].map(key=>[key,pcm])))};
}
test('both inline corrections require revision, Pi authorization, matching effects and later resumption',()=>{
  const {read}=corrected();
  assert(read().strict);
  for(const mutate of [
    x=>x.events.find(e=>e.event==='tool_call'&&e.id==='c5').args.revise_at=1,
    x=>x.events.find(e=>e.event==='intent').ms=3121,
    x=>x.events.find(e=>e.event==='intent').line=3,
    x=>x.events.find(e=>e.event==='pi.before'&&e.id==='c5').permitted=false,
    x=>x.events.find(e=>e.event==='device'&&e.id==='c6').hash='bad',
    x=>x.row.document='戊\n乙\n己'
  ]){
    const x=corrected();
    mutate(x);
    assert(!x.read().strict);
  }
});

function waited(){
  const x=corrected();
  x.row.arm='turn-J';
  const rows=x.events;
  for(const e of rows){
    if(e.arm)e.arm='J';
    if(e.event==='tool_call'&&e.id==='c5')e.unit=6;
    if(e.event==='intent'&&e.id==='c5')e.unit=7;
    if(e.event==='quiet'&&e.turn===3){e.at=6020;e.ms=6021}
  }
  const id='prior',revision=2;
  rows.push(
    {ms:5500,event:'tool_call',name:'type',args:{line:4,text:'丁'},id,revision,unit:5},
    {ms:5500,event:'refused',id,revision,reason:'listening'},
    {ms:5501,event:'defer.result',id,revision},
    {ms:6020,event:'release',id,revision,at:6020},
    {ms:6020,event:'tool_result',id,revision,result:{posted:false}},
    {ms:6021,event:'tool.received',id},
    {ms:7099,event:'tool.applied',id,unit_id:'unit_6'},
    {ms:7100,event:'await.unit',id:'c5',proof:id,revision,unit:6,at:6020},
    {ms:7105,event:'unit.fence',id:'c5',proof:id,revision,unit:6,index:6,start_ms:6000,unit_id:'unit_6',ok:true}
  );
  rows.sort((a,b)=>a.ms-b.ms);
  return x;
}
test('only the exact server receipt followed by matching unit completion can count',()=>{
  assert(waited().read().strict);
  for(const patch of [
    ['unit.fence',{unit_id:'unit_7'}],['unit.fence',{ms:7130}],['unit.fence',{ok:false}],
    ['await.unit',{proof:'other'}],['release',{at:5990}],['defer.result',{revision:1}]
  ]){
    const x=waited();
    Object.assign(x.events.find(e=>e.event===patch[0]),patch[1]);
    assert(!x.read().strict);
  }
});
