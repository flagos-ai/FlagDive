'use strict';

const {LiveWire}=require('./wire.cjs');

// Bridge an ordered Live stream to a bound Duplex task. Never await a
// planner on the media path. A late result cannot fail its successor.
// No transcript, task preview notification or ASR string enters Pi.
function connect({task,decide,web=true,note=()=>{}}){
  const wire=new LiveWire({web});
  let closed=false,job=null;
  function close(reason='closed'){
    if(closed)return;
    closed=true;
    wire.cancel();
    wire.stopAudio();
    task.cancel();
    note('stream.closed',{reason});
  }
  function guarded(fn){
    if(closed)throw Error('Closed stream');
    try{return fn()}catch(error){close('protocol');throw error}
  }
  function receive(event){
    return guarded(()=>{
      if(!wire.ready&&event?.type!=='ready')throw Error('No Live handshake');
      const request=wire.receive(event);
      if(!request)return;
      const work=task.delegate(request,decide);
      job=work.then(()=>{
        if(!wire.current(request))return;
        note('delegate.accepted',{seq:request.seq});
        if(task.view().status==='cancelled')close('cancelled');
      },()=>{
        if(wire.current(request))close('invalid decision');
        else note('delegate.retired',{seq:request.seq});
      });
    });
  }
  return {
    receive,close,
    input:(pcm,options)=>guarded(()=>wire.input(pcm,options)),
    interrupt:()=>guarded(()=>wire.stopAudio()),
    nextAudio:()=>closed?null:wire.nextAudio(),
    played:part=>closed?null:wire.played(part),
    settled:()=>job,
    get closed(){return closed}
  };
}
module.exports={connect};
