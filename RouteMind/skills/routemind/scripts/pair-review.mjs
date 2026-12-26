import {readFileSync} from 'node:fs';
import {pairScan} from './pairs.mjs';
export function pairReview(board,scan,trial){
  if(scan.sha256!==board.digest||trial&&trial.uuid!==board.uuid)throw Error('板图来源不一致');
  const nets=new Set(scan.pairs.flatMap(p=>[p.positive,p.negative]).filter(Boolean));
  const encode=b=>[...b.shapes,...b.arcs].filter(s=>nets.has(s.net)).map(({id,a,b,r,net,layer,points,arcLength})=>({id,a,b,r,net,layer,points,arcLength}));
  const raw=encode(board),before=new Map(raw.map(s=>[s.id,s]));
  const now=trial?encode(trial):raw;
  const changed=trial?now.filter(s=>JSON.stringify(s)!==JSON.stringify(before.get(s.id))):[];
  const currentIds=new Set(now.map(s=>s.id)),removed=raw.filter(s=>!currentIds.has(s.id));
  const after=trial?pairScan(trial,scan.limits).pairs:[];
  const data={scan,raw,now:trial?now:[],changed,removed,after};
  return readFileSync(new URL('./pair-review.html',import.meta.url),'utf8')
    .replace('/*DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
}
