// Explicit LAN integration check. Only an opaque test plane and digital silence.
'use strict';
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const {RTCTransport,streamRTC}=require('../FlagDive/rtc/transport.cjs');
const {resolve}=require('node:path');
const {execFileSync}=require('node:child_process');
const {gateway}=require('../FlagDive/gateway.cjs');
const route=execFileSync('/sbin/route',['-n','get',gateway()],{encoding:'utf8',timeout:2000});
if(!/interface: en\d+/.test(route))throw Error('LAN only');
let held=0,packets;
function note(type,data){
  if(type==='frame'&&data.held)held++;
  if(type==='rtc.rtp')packets=data;
}
const voice=new Realtime({
  transport:()=>new RTCTransport({binary:resolve('.build/SurfaceRTC'),doc:'-',image:'-',test:true,
    note,shown(){}}),
  hz:10,tools:[],
  emit(type,data){
    if(type==='failure')console.error(data.message);
    if(type==='ready')streamRTC({voice,pcm:Buffer.alloc(0),start(){},finish:n=>n===5})
      .catch(e=>voice.close(e.message));
  },
  onClose(stats){
    console.log(JSON.stringify({...stats,held,rtp:packets}));
    if(stats.errors||!packets||stats.units!==5||stats.accepted!==50)process.exitCode=1;
  }
});
voice.connect();
