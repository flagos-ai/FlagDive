'use strict';
// Only a complete, read-only progress question may release a transient
// admission hold. Uncertain speech goes to the normal interruption path.
function progressQuestion(text){
  const s=text.normalize('NFKC').replace(/[\s，,。.!！?？]/gu,'');
  return /^(?:(?:请问|我想问一下|我想知道|那个|你|现在|已经|目前|这会儿|任务|工作|的|一共|总共|都|还|刚才|到现在))*(?:(?:进度|进展)(?:怎么样|怎样|如何|到哪了|到哪里了|是多少)|(?:做|写|处理|执行|进行|完成|做到|写到|进行到|执行到|处理到|做完|写完|还剩|剩下|剩)(?:了|到)?(?:第)?(?:几|多少|哪)(?:个|件|张|项|页|步|行|条|份|里|儿)?(?:没完成|没有完成|完成了|了|啦|啊|呢|吗)?)$/u.test(s);
}
function speechFloor({note,interrupt,progress,now=Date.now}){
  let hold;
  function begin(onset){
    if(hold)return;
    hold={...Promise.withResolvers(),onset,text:''};
    note('admission.held',{onset,blocked_ms:now()-onset});
  }
  function finish(readOnly){
    const old=hold;
    if(!old)return;
    hold=null;
    try{
      note('admission.classified',{readOnly,elapsed_ms:now()-old.onset});
      if(readOnly)progress();else interrupt(old.onset);
    }finally{old.resolve()}
  }
  return {begin,get held(){return !!hold},
    hear(text){
      if(hold&&text!==hold.text){hold.text=text;hold.updated=now()}
    },
    tick(listening){
      if(!hold)return;
      const age=now()-hold.onset;
      // VAD may finish between two partial ASR results. Keep writes
      // blocked for a bounded recognition tail, including late negations.
      if(listening)delete hold.quiet;
      else hold.quiet??=now();
      if(!listening&&now()-hold.quiet>=450&&now()-hold.updated>=180&&progressQuestion(hold.text))finish(true);
      else if(age>=3200||/(?:^把|^将|修改|改成|换成|取消|暂停|停止|别再|不要|接管)/u.test(hold.text))finish(false);
    },
    async wait(check){
      const waited=!!hold;
      while(hold){await hold.promise;check()}
      return waited;
    },
    discard(){const old=hold;hold=null;old?.resolve()}
  };
}
module.exports={progressQuestion,speechFloor};
