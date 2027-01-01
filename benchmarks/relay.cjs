#!/usr/bin/env node
// The media helper can only request the next frame on this run's private socket.
const socket=require('node:net').connect(process.argv[2]);
process.stdin.pipe(socket).pipe(process.stdout);
socket.on('close',()=>process.stdin.destroy());
