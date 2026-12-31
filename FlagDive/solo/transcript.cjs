'use strict';

// A display boundary, never a parser for executable actions. A partial
// signature may span deltas. Responses can interleave on the wire.
const xml=['<function','<param','<tool_call','</function','</param','</tool_call'];
class Transcript {
  #streams=new Map();
  constructor(names=[]){
    this.json=['{"tool_call":','{"tool_calls":','{"type":"function_call"',...names.map(n=>'{"name":'+JSON.stringify(n))];
  }
  blocked(id){return this.#streams.get(id)===null}
  push(id,delta){
    const pending=this.#streams.get(id);
    if(pending===null)return {text:'',blocked:true};
    const value=(pending??'')+delta;
    this.#streams.delete(id);
    for(const {index:i} of value.matchAll(/[<{]/g)){
      const isXML=value[i]==='<';
      const tags=isXML?xml:this.json;
      const tail=isXML?value.slice(i,i+12).toLowerCase():value.slice(i,i+160).replace(/\s/g,'');
      if(tags.some(tag=>tail.startsWith(tag))){
        this.#streams.set(id,null);
        return {text:value.slice(0,i),blocked:true,first:true,format:isXML?'xml':'json'};
      }
      if(value.length-i<160&&tags.some(tag=>tag.startsWith(tail))){
        this.#streams.set(id,value.slice(i));
        return {text:value.slice(0,i)};
      }
    }
    return {text:value};
  }
  end(id){this.#streams.delete(id)}
}
module.exports={Transcript};
