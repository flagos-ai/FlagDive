'use strict';

const {LiveWire}=require('./wire.cjs');
const {isStop}=require('./duplex.cjs');

// Bridge an ordered Live stream to a bound Duplex task. Never await a
// planner on the media path. A late result cannot fail its successor.
// No transcript, task preview notification or ASR string enters Pi.
function connect({task,decide,web=true,note=()=>{},sendControl}){
  const wire=new LiveWire({web});
  let closed=false,job=null,held=null,protectedTurn=false;
  function close(reason='closed'){
    if(closed)return;
    closed=true;
    held=null;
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
      // The Web backend may start a new reply after returning to listen.
      // Stop it without claiming playback or invalidating the desktop task.
      if(event.type==='audio_packet'&&event.packet?.type==='audio'&&
          event.packet.epoch===wire.epoch&&task.view().muted){
        const command=wire.stopAudio();
        if(sendControl)sendControl(command);
        else return command;
      }
      if(!request)return;
      // A chunk sequence alone cannot attribute a replacement plan to a
      // user revision. A bound admission decision owns the overlapping turn.
      if((held||protectedTurn)&&!request.goals.some(isStop)){
        wire.cancel();
        note('delegate.unbound',{seq:request.seq});
        return;
      }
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
    // Freeze the next slice without resetting the server epoch. The web
    // sender's playback window bounds the backlog while intent is unknown.
    holdAudio:()=>guarded(()=>{
      if(!wire.ready)throw Error('No Live handshake');
      wire.cancel();
      held=Object.freeze({epoch:wire.epoch});
      return held;
    }),
    releaseAudio(ticket,{discard=false,kind}={}){
      if(!ticket||closed||ticket!==held)return null;
      held=null;
      if(kind)protectedTurn=!['revise','append','resume'].includes(kind);
      // A server-side listen transition already invalidated that audio.
      return discard&&ticket.epoch===wire.epoch?wire.stopAudio():null;
    },
    interrupt:()=>guarded(()=>{held=null;return wire.stopAudio()}),
    nextAudio:()=>closed||held||task.view().muted?null:wire.nextAudio(),
    played:part=>closed?null:wire.played(part),
    settled:()=>job,
    get closed(){return closed}
  };
}
module.exports={connect};
