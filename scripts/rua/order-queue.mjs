import {isDeepStrictEqual as same} from 'node:util';
import {queueCases,queueColors} from './redirects.mjs';

// Fixed pilot. Order numbers, not colors, identify the two red parcels.
export const queueId='queue-1-3';
export const queueTemplate='ORDER | COLOR | REQUESTED | ACTUAL\n1 | red | A | -\n2 | blue | A | -\n3 | red | C | -\n4 | blue | B | B\n';

export function queueSheet(scenario){
  if(!Object.hasOwn(queueCases,scenario))throw Error('Invalid queue scenario');
  const {intent,bins,step}=queueCases[scenario];
  return {
    parse(text,id){
      if(id!==queueId||text!==queueTemplate)throw Error('Unexpected queue sheet');
      return text;
    },
    bind(text,picked){
      const destinations=text.split('\n').slice(1,4).map(line=>line.split(' | ')[2]);
      const order={id:queueId,scenario,destinations};
      if(!same(picked,order))throw Error('Queue selection mismatch');
      return order;
    },
    finish(text,order,evidence){
      const items=[0,1,2];
      if(!evidence||!same(evidence.colors,queueColors(17))||!same(evidence.lifts,items)||
          !same(evidence.releases,items)||!same(evidence.bins,bins)||!same(evidence.settled,bins)||
          evidence.held!==null||evidence.intent!==intent||!same(evidence.changed,[step])||
          evidence.stale!==0||evidence.stale_rejected!==true||evidence.disposition!=='order_redirected')
        throw Error('Unverified queue evidence');
      const lines=text.split('\n');
      for(const i of items){
        const expected=i*2+1===step?'B':order.destinations[i];
        if(evidence.settled[i]!==expected)throw Error('Wrong order changed');
        lines[i+1]=lines[i+1].replace(/-$/,expected);
      }
      return lines.join('\n');
    }
  };
}
