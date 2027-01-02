'use strict';
const https=require('node:https');
// No redirects, ambient authorization, SDK retries or unbounded bodies.
function send(address,body,signal,key){
  return new Promise((resolve,reject)=>{
    const payload=Buffer.from(JSON.stringify(body));
    const req=https.request({...address,path:'/v1/chat/completions',method:'POST',
      agent:false,rejectUnauthorized:true,signal,
      headers:{...(key?{Authorization:'Bearer '+key}:{}),'Content-Type':'application/json','Content-Length':payload.length}},res=>{
      const parts=[];
      let n=0;
      res.on('error',reject);
      if(res.statusCode!==200){res.destroy();reject(Error('Private inference unavailable'));return}
      res.on('data',piece=>{
        n+=piece.length;
        if(n>32768){res.destroy(Error('Oversized plan'));return}
        parts.push(piece);
      });
      res.on('end',()=>{
        try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}
        catch{reject(Error('Invalid planning response'))}
      });
    });
    req.on('error',reject);
    req.end(payload);
  });
}
module.exports={send};
