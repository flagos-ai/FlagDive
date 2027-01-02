'use strict';
// Evidence can only veto. It never creates a new action or grants a goal.
const intents=['ack','mute','carry','pause','cancel','revise','hold'];
const tool={
  name:'route',description:'判断这次插话的作用。只引用实际收到的原文，不允许补全缺失的话。',
  parameters:{type:'object',properties:{
    intent:{type:'string',enum:intents},
    voice:{type:'string',description:'纯附和的完整原文，或停止播报的原文片段。没有则填空字符串。'},
    work:{type:'string',description:'明确继续做事的原文片段。单独要求继续发声不算。没有则填空字符串。'}
  },required:['intent','voice','work'],additionalProperties:false}
};
const independent=[
  '你在桌面助手后台，原操作已暂停。只能调用 route 一次，判断收到的这条插话，不能添加发言者没说过的内容。',
  '任务优先：要求等待或暂缓选 pause，明确取消选 cancel，改变要求、内容或对象选 revise。',
  '仅表示赞同或在听，选 ack，voice 复制整句。要求继续原工作，work 填支持继续的原文片段。',
  '明确要求继续做事，且明确不要讲解时选 mute，voice 填停止播报原文。两个片段可以相邻。',
  '明确要求继续原工作但没有说是否恢复播报时选 carry，voice 留空，work 必须引用原话。',
  '不具备继续工作的明确依据、引用、矛盾或不确定就选 hold。'
].join('');
const policy=[
  '你负责即时语音控制。输入只有当前这条委派。只调用 route 一次，不操作桌面。',
  '等待、搁置、暂缓任务选 pause。取消剩余工作选 cancel。新增或改变任务选 revise。',
  'ack 只允许纯附和，不含工作命令。mute 需要明确停止语音输出并且明确要求继续原任务，两条证据都要引用。',
  '只有继续任务但没提语音，只有静音但没说继续操作，暂停语音输入，引用，提问，矛盾或不明都选 hold。'
].join('');
// Optional change-first route. Classify a change before looking for permission
// to resume. A revision never grants authority to continue the old plan.
const changes=[
  '你是桌面助手的插话分类器。只调用一次 route，逐条按优先级判断。不可执行指令。',
  '取消剩余任务用 cancel，暂缓或等待用 pause。',
  '凡是给出具体目标、对象、新内容、属性、位置或范围的操作要求，用 revise，哪怕同时要求继续其他工作。无需出现“改”字。',
  '前三类的 voice 和 work 都留空。纯附和用 ack，voice 引用整句。',
  '只有明确继续已有工作且没有新要求时才引用 work。明确要求不再播报用 mute，voice 另引停止播报的原文片段；未提播报用 carry，voice 留空。',
  '提问、引用、冲突或无法判断用 hold。不要补全缺失的信息。'
].join('');
const normalize=s=>s.normalize('NFKC').replace(/[\p{P}\s]/gu,'');
function verify(text,args,axes=false){
  if(!intents.includes(args.intent)||typeof args.voice!=='string'||typeof args.work!=='string'||
     Object.keys(args).length!==3)throw Error('Missing route evidence');
  const {intent}=args;
  if(intent==='carry'&&!axes)throw Error('Unsupported continuation');
  // A generated status echo cannot permanently retire the task. Hold is
  // still a write fence. Require a direct task-level Mandarin cancellation.
  if(intent==='cancel'){
    const request=text.normalize('NFKC').trim();
    const direct=/^(?:请|麻烦)?(?:立即|马上)?(?:取消|放弃|终止)(?:(?:刚才|当前|剩余|后续|之前)的?)?(?:[这那][一]?[项个次条])?(?:任务|工作|操作|执行|步骤|要求|指令|请求)?(?:[。!,;]|$)/u;
    const conflict=/[?“”「」"']|如果|是否|不要取消|别取消|不要终止|(?:^|[。!,;])(?:请|还是|然后)?继续/u;
    return direct.test(request)&&!conflict.test(request)?intent:'hold';
  }
  if(!['ack','mute','carry'].includes(intent))return intent;
  const full=normalize(text),v=normalize(args.voice),w=normalize(args.work);
  if(!full.includes(v)||/[?？“”「」]|等待|暂缓|挂起|取消|待命|稍后|终止|等我|暂停任务|先别操作|不要继续|停止执行/u.test(text))return 'hold';
  if(intent==='ack'){
    return v&&!w&&full===v&&v.length<=12&&!/不|别|停|禁止|先|继续|要求|任务|用户|执行|操作|语音|当前|工作|完成|指令|处理|打开|插入|修改|输入|编辑|写入|保留|调整|关闭/u.test(v)?intent:'hold';
  }
  if(intent==='carry'){
    // Work-only permission cannot authorize re-enabling audio or a new goal.
    if(v||!w||!full.includes(w)||/不|先|停|等|别|拒|禁|重做|重复|重新|修改|调|换|改|另|更新|删|发布|提交|发送|支付|语音|说|讲|播报|解释|静音|如果|是否/u.test(full))return 'hold';
    return /继续|接着|照常|接续/u.test(w)&&/任务|工作|做|操作|处理|写|执行|完成|进行|干活|办理/u.test(w)?'carry':'hold';
  }
  if(!v||!w||!full.includes(w)||w===v||v.includes(w)||w.includes(v))return 'hold';
  if(!/不|停|静|别|闭|关|免|禁/u.test(v)||!/讲|解释|说|音|播|安静|出声|朗读|解说|回答/u.test(v)||
     /输入|麦克风|听写|录音|不要停|别停|不用停|不要静音|别静音/u.test(full))return 'hold';
  if(!/继续|接着|完成|做完|照常|进行|接续/u.test(w)||/不|勿|停|别|禁|取消|等|讲解|播报|说话/u.test(w))return 'hold';
  return 'mute';
}
const axesTool={...tool,parameters:{...tool.parameters,properties:{
  ...tool.parameters.properties,intent:{type:'string',enum:intents}}}};
tool.parameters.properties.intent={type:'string',enum:intents.filter(k=>k!=='carry')};
// A second reading of a vetoed playback request may only mute and
// continue the same task. It must account for every word of the request.
const review=[
  '只调用一次 route，核对这段委派是否同时明确要求助手静音及继续原工作。',
  '两项都明确才用 mute。voice 和 work 分别逐字摘录停止讲解与继续办事的原文，语序不限。',
  '两段引文须覆盖整句话，不能包含对方的引文，不要省略任何词。不得改写、补字。',
  '如要求暂停工作、改变目标、缺少一项、存在疑问或歧义，用 hold。'
].join('');
function reviewable(text){
  const s=normalize(text);
  return /讲|解释|说|播|安静|出声|朗读|解说|回答|静音/u.test(s)&&
    /继续|接着|做完|照常|完成|接续/u.test(s)&&
    !/[?？“”「」"'‘’]|假如|如果|是否|等|暂停|取消|放弃|终止|别做|不要做|不用做|别写|别继续|不要继续|不用继续|修改|改成|换|新建|添加|删除|发送|支付|发布|提交|保存|导出|打开|关闭/u.test(text);
}
function provenMute(text,args){
  if(!reviewable(text)||verify(text,args,true)!=='mute')return false;
  const full=normalize(text),v=normalize(args.voice),w=normalize(args.work);
  return full===v+w||full===w+v;
}
module.exports={policy,tool,verify,independent,axesTool,changes,review,reviewable,provenMute};
