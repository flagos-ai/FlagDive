'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ReplyTail}=require('../FlagDive/solo/turns.cjs');

function expiresAt(tail,time){
  assert.equal(tail.expired(time-1),false);
  assert.equal(tail.expired(time),true);
  assert.equal(tail.expired(time+1),true);
}

test('reply activity before a tool receipt never starts the countdown',()=>{
  const tail=new ReplyTail();
  assert.equal(tail.expired(0),false);
  tail.bump(1200);
  assert.equal(tail.expired(30000),false);
  tail.start(30500,true);
  expiresAt(tail,33100);
});

test('disabled reply tail keeps the fixed 1200 ms grace even while audio is arriving',()=>{
  const tail=new ReplyTail();
  tail.start(500,false);
  tail.bump(1699);
  expiresAt(tail,1700);
});

test('early reply activity cannot shorten the initial 2600 ms grace',()=>{
  const tail=new ReplyTail();
  tail.start(0,true);
  tail.bump(50);
  expiresAt(tail,2600);
});

test('a live reply extends the grace to 1800 ms after the most recent activity',()=>{
  const tail=new ReplyTail();
  tail.start(2000,true);
  tail.bump(4500);
  assert.equal(tail.expired(6200),false);
  tail.bump(6200);
  expiresAt(tail,8000);
});

test('continuous reply activity cannot extend the tail past 14 seconds from receipt',()=>{
  const tail=new ReplyTail();
  tail.start(25000,true);
  for(let now=26000;now<39000;now+=1000)tail.bump(now);
  tail.bump(38999);
  expiresAt(tail,39000);
});
