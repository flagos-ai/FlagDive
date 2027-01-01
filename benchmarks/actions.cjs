'use strict';
// The actor never receives selectors, scores, DOM state or a binding to a game.
function tools(owl=false){
  const point='x,y normalized over the full image, 0,0 at top left and 1000,1000 at bottom right.';
  return [
    owl?tool('click','Click once on a visible target.',{target:'Short description of the intended control, exact label and relative position. No actions.'}):
      tool('click','Click once at a visible point.',{point}),
    tool('move','Move the mouse without pressing.',{point}),
    tool('drag','Press and drag the mouse in a straight line, then release.',{start:point,end:point}),
    tool('key','Press a single key.',{key:'One letter or digit, Space, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Shift, Enter, Backspace, Tab or Escape.'}),
    tool('finish','Stop only at the final results.')
  ];
}
// Input permissions only. The official user text can narrow the keyboard
// surface, never pick a key, point, timing or target. The word "keyboard"
// by itself describes a device, not an instruction to use a key.
function controls(brief,owl=false){
  const named=new Set(brief.match(/\b(?:Enter|Tab|Backspace|Space|Escape|Shift|ArrowLeft|ArrowRight|ArrowUp|ArrowDown)\b/g));
  if(/\barrows?\b/i.test(brief))for(const d of ['Left','Right','Up','Down'])named.add('Arrow'+d);
  const text=/\b(?:press|type|typing|keys?|keystrokes?|shortcut|hotkey)\b/i.test(brief)||/\b[A-Z]\b/.test(brief);
  const declarations=tools(owl).filter(t=>t.name!=='key'||text||named.size);
  const key=declarations.find(t=>t.name==='key');
  if(key){
    key.description='Press one task-authorized key only at its cue.';
    key.parameters.properties.key.description='One letter, digit, or exact named key from the user instructions.';
  }
  return {declarations,check(cmd){
    if(cmd.action==='key'&&!named.has(cmd.key)&&!(text&&/^[a-zA-Z0-9]$/.test(cmd.key)))
      throw Error('key_not_authorized');
  }};
}
function point(value,width=1280,height=800){
  const text=typeof value==='string'?value.trim():'';
  const input=text.startsWith('[')&&text.endsWith(']')?text.slice(1,-1):text;
  const pair=/^([0-9]{1,4}), ?([0-9]{1,4})$/.exec(input);
  if(!pair||+pair[1]>1000||+pair[2]>1000)throw Error('invalid point');
  return [Math.round(pair[1]*(width-1)/1000),Math.round(pair[2]*(height-1)/1000)];
}
function action(name,args){
  if(name==='click'||name==='move')return {action:name,at:point(args.point)};
  if(name==='drag')return {action:name,at:point(args.start),end:point(args.end)};
  if(name==='key'&&typeof args.key==='string'&&/^(?:[a-zA-Z0-9]|Space|Arrow(?:Left|Right|Up|Down)|Shift|Enter|Backspace|Tab|Escape)$/.test(args.key))
    return {action:name,key:args.key};
  throw Error('invalid input');
}
// Repeated non-progress on identical pixels is a reason to reconsider, not
// a reason to synthesize an alternative input. New pixels reset this budget.
class InputGuard {
  history=[];
  same(frame){return this.stamp===frame.stamp&&this.epoch===frame.epoch}
  check(cmd,frame){
    if(!this.same(frame))return;
    const key=JSON.stringify(cmd);
    if(this.history.filter(x=>x===key).length>=2)throw Error('repeated_without_change');
  }
  record(cmd,before,after){
    if(!this.same(before))this.history=[];
    if(!after||before.stamp!==after.stamp||before.epoch!==after.epoch){this.history=[];return}
    this.history.push(JSON.stringify(cmd));
    if(this.history.length>6)this.history.shift();
    Object.assign(this,{stamp:after.stamp,epoch:after.epoch});
  }
}
// A passive wait may toggle a caret or a notification between two
// otherwise identical, ineffective shortcuts. Only refuse on a screen
// previously observed with this same combination and no visible effect.
class ShortcutGuard {
  scenes=[];
  fingerprint(jpeg){return require('node:crypto').createHash('sha256').update(jpeg).digest('hex')}
  check(cmd,jpeg){
    if(cmd.action!=='HOTKEY'||cmd.keys.join('+')!==this.key||this.scenes.length<2)return;
    if(this.scenes.includes(this.fingerprint(jpeg)))throw Error('repeated_without_change');
  }
  record(cmd,jpeg,changed){
    if(cmd.action==='WAIT')return;
    const key=cmd.action==='HOTKEY'?cmd.keys.join('+'):null;
    if(!key||changed||key!==this.key)this.scenes=[];
    this.key=key;
    if(key&&!changed){
      this.scenes.push(this.fingerprint(jpeg));
      if(this.scenes.length>4)this.scenes.shift();
    }
  }
}
function retirePending(voice,issued,pendingId){
    // Never tell the model a posted input was refused just because its
    // pixel review was interrupted. An in-flight post is uncertain.
    for(const [id,status] of voice.calls)if(status==='waiting'){
      const uncertain=pendingId===id;
      voice.respond(id,issued.has(id)?{posted:true,status:'effect_unknown'}:
        {posted:false,status:uncertain?'posting_unknown':'cancelled'});
    }
}

const tool=(name,description,fields={})=>({name,description,parameters:{type:'object',additionalProperties:false,
    properties:Object.fromEntries(Object.entries(fields).map(([key,description])=>[key,{type:'string',description}])),
    required:Object.keys(fields)}});
module.exports={tools,controls,action,InputGuard,ShortcutGuard,retirePending,point,tool};
