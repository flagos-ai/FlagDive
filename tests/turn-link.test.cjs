'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {TurnLink}=require('../FlagDive/rtc/turn-link.cjs');

function fixture(){
  const relays=[],log=[];
  const link=new TurnLink({
    driver:{binary:'capture',file:'test.key'},note:(type,data)=>log.push({type,...data}),
    create:options=>{
      const raw=Object.assign(new EventEmitter(),options,{
        bufferedAmount:27,sent:new Map(),out:[],terminations:0,
        send(line){this.out.push(JSON.parse(line))},
        terminate(){this.terminations++},
        push(type,data={}){this.emit('message',Buffer.from(JSON.stringify({type,...data})),false)},
        marker(turn){this.push('rtc.turn',{turn})}
      });
      relays.push(raw);
      return raw;
    }
  });
  function open(gen){
    const messages=[],frames=[],notes=[],errors=[];
    const socket=link.open({gen,shown:f=>frames.push(f),note:(type,data)=>notes.push({type,...data})});
    socket.on('message',(bytes,binary)=>{
      assert.equal(binary,false);
      messages.push(JSON.parse(bytes));
    });
    socket.on('error',error=>errors.push(error.message));
    return {socket,raw:relays.at(-1),messages,frames,notes,errors};
  }
  return {open,link,relays,log};
}

test('retirement drops late audio, calls, frames and session events until the new relay marker',()=>{
  const {open,link,relays}=fixture();
  const first=open(10),raw=first.raw;
  assert.equal(raw.turns,true);
  assert.throws(()=>open(11),/idle/);
  raw.marker(0);
  raw.push('session.created');
  first.socket.start=100;
  raw.sent.set(0,{t_ms:0});
  link.retire(10);
  const next=open(11);
  link.retire(10);
  first.socket.terminate();
  first.socket.start=500;
  assert.equal(raw.start,100);
  assert.deepEqual(raw.out,[{type:'rtc.rotate',turn:1}]);
  assert.equal(first.socket.readyState,3);
  assert.throws(()=>first.socket.send('{}'));
  raw.push('session.created');
  raw.push('session.closed');
  raw.push('response.output_audio.delta',{delta:'old'});
  raw.push('response.function_call_arguments.done',{call_id:'retired'});
  raw.note('frame',{index:8});
  raw.shown({id:8});
  assert.equal(next.socket.readyState,0);
  assert.throws(()=>next.socket.send('{}'));
  raw.marker(1);
  assert.equal(raw.sent.size,0);
  assert.throws(()=>next.socket.send('{}'));
  raw.push('session.created',{session:{id:'new'}});
  raw.note('frame',{index:0});
  raw.shown({id:9});
  next.socket.send('{"type":"session.update"}');
  assert.equal(next.socket.bufferedAmount,27);
  assert.equal(raw.out.at(-1).type,'session.update');
  assert.deepEqual(first.messages,[{type:'session.created'}]);
  assert.deepEqual(next.messages,[{type:'session.created',session:{id:'new'}}]);
  assert.deepEqual(next.notes,[{type:'frame',index:0}]);
  assert.deepEqual(next.frames,[{id:9}]);
  assert.deepEqual(next.errors,[]);
  assert.equal(relays.length,1);
  assert.equal(raw.terminations,0);
});

test('session.created arriving during native readback is delivered once after listeners attach',async()=>{
  const {open,link}=fixture();
  const {raw}=open(0);
  raw.marker(0);
  raw.push('session.created');
  link.retire(0);
  raw.marker(1);
  raw.push('session.created',{session:{id:'cached'}});
  const next=open(1);
  assert.deepEqual(next.messages,[]);
  await Promise.resolve();
  assert.equal(next.socket.readyState,1);
  assert.deepEqual(next.messages,[{type:'session.created',session:{id:'cached'}}]);
  assert.deepEqual(next.errors,[]);
});

test('a second interruption before cached delivery cannot consume the next handshake',async()=>{
  const {open,link}=fixture();
  const {raw}=open(0);
  raw.marker(0);
  raw.push('session.created');
  link.retire(0);
  raw.marker(1);
  raw.push('session.created',{session:{id:'discard'}});
  const skipped=open(1);
  link.retire(1);
  raw.marker(2);
  raw.push('session.created',{session:{id:'latest'}});
  const current=open(2);
  await Promise.resolve();
  assert.deepEqual(skipped.messages,[]);
  assert.equal(skipped.socket.readyState,3);
  assert.deepEqual(current.messages,[{type:'session.created',session:{id:'latest'}}]);
  assert.deepEqual(current.errors,[]);
});

test('wrong and repeated turn markers report an error without acknowledging a new turn',()=>{
  for(const invalid of [0,2,'1',null]){
    const {open,link,log}=fixture();
    const {raw}=open(0);
    raw.marker(0);
    raw.push('session.created');
    link.retire(0);
    const next=open(1);
    raw.marker(invalid);
    assert.match(next.errors[0],/Unexpected media turn/);
    assert.deepEqual(next.messages,[]);
    assert.equal(log.filter(e=>e.type==='relay.ready').length,1);
  }
  const {raw,errors}=fixture().open(0);
  raw.marker(0);
  raw.marker(0);
  assert.match(errors[0],/Unexpected media turn/);
});

test('an error in the gap between turns is reported to the next socket',async()=>{
  const {open,link}=fixture();
  const {raw}=open(0);
  raw.marker(0);
  link.retire(0);
  raw.marker(1);
  raw.push('response.output_audio.delta',{delta:'unexpected'});
  const next=open(1);
  await Promise.resolve();
  assert.match(next.errors[0],/Unexpected idle event/);
  assert.deepEqual(next.messages,[]);
});

test('normal completion closes the physical link exactly once',async()=>{
  const {open,link}=fixture();
  const {socket,raw,errors}=open(0);
  raw.marker(0);
  raw.push('session.created');
  let closed=0;
  socket.on('close',()=>closed++);
  raw.push('session.closed');
  socket.close();
  raw.emit('close');
  link.close();
  await Promise.resolve();
  assert.equal(closed,1);
  assert.equal(raw.terminations,1);
  assert.deepEqual(errors,[]);
  assert.throws(()=>open(1),/idle/);
});

test('legacy relay and interrupted rotation reconnect without admitting stale transport events',()=>{
  for(const rotate of [false,true]){
    const {open,link}=fixture();
    const {raw}=open(0);
    if(rotate)raw.marker(0);
    raw.push('session.created');
    link.retire(0);
    if(rotate){open(1);link.retire(1)}
    assert.equal(raw.terminations,1);
    assert.equal(raw.out.length,rotate?1:0);
    const next=open(2);
    assert.notEqual(next.raw,raw);
    raw.push('session.created');
    raw.emit('error',Error('retired'));
    raw.emit('close');
    next.raw.push('session.created',{session:{id:'reconnected'}});
    raw.note('frame',{index:0});
    raw.shown({id:1});
    assert.deepEqual(next.errors,[]);
    assert.deepEqual(next.messages,[{type:'session.created',session:{id:'reconnected'}}]);
    assert.deepEqual(next.notes,[]);
    assert.deepEqual(next.frames,[]);
  }
});

test('failure to send a rotate request falls back to a fresh physical link',()=>{
  const {open,link}=fixture();
  const {raw}=open(0);
  raw.marker(0);
  raw.push('session.created');
  raw.send=()=>{throw Error('closed channel')};
  link.retire(0);
  assert.equal(raw.terminations,1);
  const next=open(1);
  next.raw.marker(0);
  next.raw.push('session.created');
  assert.notEqual(next.raw,raw);
  assert.deepEqual(next.errors,[]);
  assert.equal(next.socket.readyState,1);
});

test('speculative signaling never starts video before document binding',()=>{
  const {link,relays,open}=fixture();
  link.preconnect();
  const raw=relays[0];
  assert.equal(raw.deferCapture,true);
  raw.push('rtc.waiting');
  assert.throws(()=>open(0),/Unverified/);
  assert.deepEqual(raw.out,[]);
  link.driver.windowId=33;
  const first=open(0);
  assert.equal(first.raw,raw);
  assert.deepEqual(raw.out,[{type:'rtc.activate'}]);
  assert.throws(()=>link.preconnect(),/idle/);
  link.close();
});
test('expiry or cancellation cannot release the speculative capture gate',()=>{
  for(const cancel of [false,true]){
    const {link,relays,open}=fixture();
    link.preconnect();
    const raw=relays[0];
    raw.push('rtc.waiting');
    link.waitingAt-=6000;
    if(cancel)link.close();
    else{
      link.driver.windowId=5;
      const first=open(0);
      assert.notEqual(first.raw,raw);
      assert.equal(first.raw.deferCapture,false);
    }
    assert.equal(raw.terminations,1);
    assert.deepEqual(raw.out,[]);
  }
});
