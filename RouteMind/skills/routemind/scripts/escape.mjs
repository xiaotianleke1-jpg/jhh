// Joint array escape planning. Site offsets are derived from package pitch,
// never from pre-existing routes on another copy.
import {lineDistance} from './copper.mjs';
import {trackDistance} from './arcs.mjs';
import {hit} from './features.mjs';
const round=x=>+x.toFixed(5);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const seg=(a,b,r,net,layer=1)=>({a,b,r,net,layer,via:layer===null});
export const gap=(a,b)=>trackDistance(a,b,lineDistance)-a.r-b.r;
const collides=(s,t,r)=>(s.via||t.via||s.layer===t.layer)&&gap(s,t)<(s.via&&t.via?r.holeGapMil:r.clearanceMil)-1e-7;

function options(p,board,r,edge){
  const {pitchMil:pitch,widthMil:w,diameterMil:d,clearanceMil:c,region}=r;
  const size=2*pitch+d+r.padGapMil+r.holeGapMil+c;
  const a=p.center;
  const near=s=>s.right>=a[0]-size&&s.left<=a[0]+size&&s.high>=a[1]-size&&s.low<=a[1]+size;
  const copper=[...board.shapes,...board.arcs].filter(near);
  const features=[...board.features,...board.guards].filter(f=>(near(f)||f.kind==='OUTLINE')&&!(region&&f.guard&&f.id===region.id&&f.reason==='约束区域'));
  const cfg={clearanceMil:r.padGapMil,keepoutMarginMil:r.padGapMil,edgeMarginMil:r.edgeMil};
  const clean=s=>!copper.some(o=>collides(s,o,r))&&
    !features.some(f=>(f!==p||s.via)&&hit(s,f,cfg,lineDistance,true)!==undefined);
  const picks=[];
  // Outer rows can escape towards the edge between two half-pitch sites.
  // Recheck every stroke and the drill just as for the standard sites.
  const steps=edge?[-1,1,-3,3,-1.75,1.75,-2,2]:[-1,1,-3,3];
  for(const dx of steps)for(const dy of steps){
    if(edge&&Math.min(Math.abs(dx),Math.abs(dy))!==1&&Math.abs(dx)!==Math.abs(dy))continue;
    const v=[round(a[0]+dx*pitch/2),round(a[1]+dy*pitch/2)];
    const drill=seg(v,v,d/2,p.net,null);
    if(!clean(drill))continue;
    const routes=[];
    if(Math.abs(dx)===Math.abs(dy))routes.push([a,v]);
    else{
      const dim=Math.abs(dx)>Math.abs(dy)?0:1;
      for(const f of [0,.25,.5,.75,1]){
        const s=[...a],e=[...v],offset=Math.sign(v[dim]-a[dim])*pitch*Math.abs(Math.abs(dx)-Math.abs(dy))/2;
        s[dim]=round(s[dim]+f*offset);e[dim]=round(e[dim]-(1-f)*offset);
        routes.push([a,...(f?[s]:[]),...(f<1?[e]:[]),v]);
      }
    }
    for(const path of routes){
      const lines=path.slice(1).map((q,i)=>seg(path[i],q,w/2,p.net));
      if(!lines.every(clean))continue;
      const len=lines.reduce((n,s)=>n+distance(s.a,s.b),0);
      picks.push({net:p.net,path,at:v,drill,lines,all:[drill,...lines],cost:len+lines.length});
    }
  }
  return picks.sort((a,b)=>a.cost-b.cost);
}
export function escapes(pads,board,r,edge=false){
  const choices=pads.map(p=>({p,picks:options(p,board,r,edge)}));
  const counts=Object.fromEntries(choices.map(({p,picks})=>[p.net,picks.length]));
  const picked=[],sets=[];
  let visits=0;
  function visit(unplanned){
    if(++visits>20000||sets.length>=48)return;
    if(!unplanned.length){
      sets.push({escapes:[...picked],cost:picked.reduce((n,p)=>n+p.cost,0)});
      return;
    }
    const [first,...rest]=unplanned.sort((a,b)=>a.picks.length-b.picks.length);
    for(const opt of first.picks){
      const next=rest.map(({p,picks})=>({p,picks:picks.filter(q=>
        !opt.all.some(s=>q.all.some(t=>collides(s,t,r))))}));
      if(next.some(u=>!u.picks.length))continue;
      picked.push(opt);visit(next);picked.pop();
    }
  }
  visit(choices);
  return {counts,visits,sets:sets.sort((a,b)=>a.cost-b.cost)};
}
