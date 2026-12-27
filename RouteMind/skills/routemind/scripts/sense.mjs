// Net names are labels only. Match a two-ended inductor, two independently
// witnessed bridges, two series resistors and a cross capacitor by incidence.
import {readFileSync} from 'node:fs';
import {topology} from './copper.mjs';
import {camInspection} from './cam.mjs';
import {matchSheets} from './sense-link.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m)};
const order=(a,b)=>a.localeCompare(b,'en',{numeric:true});
const other=(part,net)=>part.pins.find(p=>p.net!==net);
const between=(p,a,b)=>a!==b&&p.pins.some(t=>t.net===a)&&p.pins.some(t=>t.net===b);
const isSeries=p=>/^P?R\d+$/.test(p.ref)&&!/(?:\/NI\b|\bDNP\b|\bDNI\b)/i.test(p.value);

export function senseGroups(components,cases){
 const byNet=new Map(),parts=new Map();
 for(const [uid,{props,pinInfoMap}] of Object.entries(components)){
  const ref=props.Designator,value=props.Value??'';
  check(ref&&props['Unique ID']===uid&&!parts.has(ref),'位号或器件身份不唯一');
  const pins=Object.entries(pinInfoMap).map(([num,p])=>{
   check(num===p.number&&typeof p.net==='string','引脚编号或网络不符');
   return {num,net:p.net};
  });
  const part={uid,ref,value,pins};
  parts.set(ref,part);
  for(const {net,num} of pins)if(net&&num){
   if(!byNet.has(net))byNet.set(net,[]);
   byNet.get(net).push({part,num});
  }
 }
 const two=p=>p.pins.length===2&&p.pins.every(t=>t.num&&t.net)&&p.pins[0].net!==p.pins[1].net;
 const links=new Map();
 for(const g of cases.filter(t=>t.kind==='BRIDGE_REVIEW')){
  const p=parts.get(g.ref),ends=g.pads.filter(o=>o.num&&o.net),middle=g.pads.filter(o=>!o.num&&!o.net);
  check(!links.has(g.ref)&&p&&p.pins.length===3&&middle.length===1&&ends.length===2&&ends[0].net!==ends[1].net&&
   ends[0].num!==ends[1].num&&g.pads.length===3&&g.pads.every(t=>p.pins.some(q=>q.num===t.num&&q.net===t.net))&&
   g.overlaps.length===2&&g.overlaps.every(n=>Number.isFinite(n)&&n>0),'跨网曝光、网络或焊盘身份不符');
  links.set(g.ref,{ref:g.ref,value:p.value,ends,middle:middle[0],overlap:Math.min(...g.overlaps),violations:g.count});
 }
 const at=(net,pred)=>(byNet.get(net)??[]).filter(({part})=>pred(part));
 function branches(terminal){
  const result=[];
  for(const {part} of at(terminal.net,p=>links.has(p.ref))){
   const bridge=links.get(part.ref),sense=bridge.ends.find(t=>t.net!==terminal.net);
   for(const {part:r} of at(sense.net,p=>two(p)&&isSeries(p))){
    const next=other(r,sense.net);
    for(const {part:u,num} of at(next.net,p=>p.pins.length>4&&/^[A-Z]*U\d+$/.test(p.ref))){
     if(u.pins.filter(t=>t.net===next.net).length!==1)continue;
     result.push({terminal,bridge,sense,series:r.ref,value:r.value,net:next.net,chip:u.ref,pin:num});
    }
   }
  }
  return result;
 }
 const candidates=[];
 for(const l of parts.values()){
  if(!two(l)||!/^P?L\d+$/.test(l.ref))continue;
  const sides=l.pins.slice().sort((a,b)=>order(a.num,b.num)).map(branches);
  for(const a of sides[0])for(const b of sides[1]){
   if(a.chip!==b.chip||a.pin===b.pin||a.series===b.series||a.bridge.ref===b.bridge.ref||
    new Set([a,b].flatMap(s=>[s.terminal.net,s.sense.net,s.net])).size!==6)continue;
   // The capacitor spans the controller side of one resistor and the
   // bridge side of the other. A common DC rail alone is insufficient.
   const caps=[];
   for(const [x,y] of [[a,b],[b,a]])for(const {part:c} of at(x.net,p=>two(p)&&/^P?C\d+$/.test(p.ref))){
    if(between(c,x.net,y.sense.net))caps.push({ref:c.ref,value:c.value,from:x.net,to:y.sense.net});
   }
   if(!caps.length)continue;
   const legs=[a,b],refs=[l.ref,a.series,b.series,a.bridge.ref,b.bridge.ref,...caps.map(t=>t.ref),a.chip];
   const keys=[...refs.slice(0,-1),...legs.map(t=>t.chip+'.'+t.pin)];
   candidates.push({inductor:l.ref,value:l.value,legs,caps,refs,keys});
  }
 }
 const usage=new Map();
 for(const g of candidates)for(const k of g.keys)usage.set(k,1+(usage.get(k)??0));
 const groups=candidates.filter(g=>g.keys.every(k=>usage.get(k)===1)).map(({keys,...g})=>g).sort((a,b)=>order(a.inductor,b.inductor));
 const matched=new Set(groups.flatMap(g=>g.legs.map(t=>t.bridge.ref)));
 const pending=[...links.values()].filter(t=>!matched.has(t.ref)).map(t=>({ref:t.ref,reason:usage.has(t.ref)?'路径不唯一':'未匹配完整电路'}));
 return {groups,pending,bridges:links.size,violations:[...links.values()].reduce((s,t)=>s+t.violations,0)};
}

function traceLeg(b,parts,leg){
 const routes=[];
 for(const net of [leg.sense.net,leg.net]){
  const path=topology(b,net);
  const pads=path.pads.filter(p=>p.kind==='PAD');
  const expected=Object.values(parts).flatMap(c=>Object.values(c.pinInfoMap)
   .filter(t=>t.net===net).map(t=>c.props.Designator+'.'+t.number));
  const labels=pads.map(p=>p.label);
  const missing=expected.filter(k=>!labels.includes(k)),extra=labels.filter(k=>!expected.includes(k));
  const unsupported=path.tracks.some(t=>!t.via&&t.type!=='LINE')||pads.some(p=>!p.mapped||!p.center);
  const lines=[],vias=[];
  let length=0;
  for(const t of path.tracks){
   if(t.via)vias.push({at:t.a,r:t.r});
   else if(t.type==='LINE'){
    length+=Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]);
    lines.push({a:t.a,b:t.b,width:t.r*2,layer:t.layer});
   }
  }
  const ok=!unsupported&&!missing.length&&!extra.length&&path.parts===1&&!path.ends.length&&expected.length>=2;
  routes.push({net,ok,missing,extra,unsupported,parts:path.parts,ends:path.ends.length,
   pads:pads.map(p=>({label:p.label,at:p.center,layer:p.layer})),lines,vias,lengthMil:+length.toFixed(3)});
 }
 return routes;
}
export function senseAudit(src,data,sch){
 const inspection=camInspection(src,data),{proof,report}=inspection,b=proof.state.b;
 const parts=proof.netlist.components,model=senseGroups(parts,report.cases);
 const groups=model.groups.map(g=>{
  const legs=g.legs.map(leg=>({...leg,routes:traceLeg(b,parts,leg)}));
  return {...g,legs,complete:legs.every(leg=>leg.routes.every(r=>r.ok))};
 });
 const routes=groups.flatMap(g=>g.legs.flatMap(l=>l.routes));
 const result={...model,groups,status:'HOLD',source:b.digest,archive:report.archive,drc:report.drc,ratlines:report.ratlines,
  stats:{nets:new Set(routes.map(r=>r.net)).size,lines:routes.reduce((s,r)=>s+r.lines.length,0),
   vias:routes.reduce((s,r)=>s+r.vias.length,0),incomplete:routes.filter(r=>!r.ok).length}};
 if(sch&&data.pair)result.sheets=matchSheets(data,sch,groups,inspection);
 return result;
}
export function sensePage(report){
 const raw=JSON.stringify(report).replaceAll('<','\\u003c');
 return readFileSync(new URL('sense.html',import.meta.url),'utf8').replace('/*DATA*/',()=>raw);
}
