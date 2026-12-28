// Read-only comparison for converted designs. Never rename a net or use an
// anonymous pad as a logical pin. Match automatic aliases only by complete
// endpoint sets, independently of how similar the network names look.
import {isDeepStrictEqual as equal} from 'node:util';
import {drillFile} from './cam-files.mjs';
import {readFileSync} from 'node:fs';
const check=(v,msg)=>{if(!v)throw Error(msg)};
const key=(uid,num)=>JSON.stringify([uid,num]);
function connections(components){
 const pins=new Map(),nets=new Map(),anonymous=[];
 for(const [uid,c] of Object.entries(components)){
  check(c.props['Unique ID']===uid&&c.props.Designator&&c.pinInfoMap,'器件身份不完整');
  for(const [num,p] of Object.entries(c.pinInfoMap)){
   check(p.number===num&&typeof p.net==='string','逻辑引脚不完整');
   if(!num){check(p.net==='','无编号引脚有网络，须人工核实');anonymous.push(c.props.Designator);continue}
   const id=key(uid,num);
   pins.set(id,p.net);
   if(!p.net)continue;
   if(!nets.has(p.net))nets.set(p.net,[]);
   nets.get(p.net).push(id);
  }
 }
 for(const list of nets.values())list.sort();
 return {pins,nets,anonymous};
}
export function comparePins(pcb,sch){
 const a=connections(pcb),b=connections(sch),aliases=[],mismatch=[],names=new Map(),differences=[];
 for(const [n,list] of a.nets){
  const other=b.pins.get(list[0]);
  if(!other||!(n===other||n.startsWith('$')&&other.startsWith('$'))||!equal(list,b.nets.get(other))){
   mismatch.push(n);continue;
  }
  names.set(n,other);if(n!==other)aliases.push([n,other]);
 }
 for(const id of new Set([...a.pins.keys(),...b.pins.keys()])){
  const x=a.pins.get(id),y=b.pins.get(id);
  if(x===y||x&&y&&names.get(x)===y)continue;
  const [uid,num]=JSON.parse(id);
  differences.push({ref:(pcb[uid]??sch[uid]).props.Designator,num,pcb:x??null,sch:y??null});
 }
 return {names,aliases,mismatch,differences,anonymous:a.anonymous,nets:a.nets.size,schematicNets:b.nets.size};
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const round=v=>+v.toFixed(4);
// Detect the specific 2 x 5 keyed header conflict by fitting eight known
// positions. Neither an unassigned pad nor the empty site authorizes an edit.
export function headerConflict(c,p,rows,origin,holes){
 const pin=c.pinInfoMap,actual=p.pinInfoMap;
 if(!equal(Object.keys(pin).sort(),['1','10','2','3','4','5','6','7','8'])||
    !equal(Object.keys(actual).sort(),['1','10','3','4','5','6','7','8','9'])||
    !pin[1].net||pin[1].net!==pin[2].net||!actual[1].net||actual[9].net!==''||
    rows.length!==9||rows.some(o=>o.hole!=='ROUND'))return;
 const byNum=new Map(rows.map(o=>[o.num,sub(o.xy,origin)]));
 if(!Object.keys(actual).every(n=>byNum.has(n)))return;
 const point=n=>byNum.get(String(n)),x=sub(point(5),point(3)),y=sub(point(4),point(3));
 const pitch=Math.hypot(...x);
 if(!(pitch>0)||Math.abs(pitch-Math.hypot(...y))>.001||Math.abs(x[0]*y[0]+x[1]*y[1])>.001*pitch)return;
 const grid=n=>point(3).map((v,i)=>v+(Math.floor((n-1)/2)-1)*x[i]+(n%2?0:y[i]));
 const drills=n=>holes.filter(h=>dist(h.xy,grid(n))<.001);
 if(![...byNum].every(([n,pos])=>dist(pos,grid(+n))<.001&&drills(+n).length===1))return;
 const nearest=Math.min(...holes.map(h=>dist(h.xy,grid(2))-h.length/2));
 if(!(nearest>0))return;
 return {ref:c.props.Designator,footprint:p.props.FootprintName,pitch:round(pitch),
  missing:grid(2).map(round),extra:point(9).map(round),net:actual[1].net,sch:pin[2].net,
  sites:Array.from({length:10},(_,i)=>({num:i+1,xy:grid(i+1).map(round),diameter:drills(i+1)[0]?.diameter??null}))};
}
export function matchSheets(data,sch,groups,inspection){
 const pair=data.pair?.value,active=sch.pages.filter(p=>!p.deleted),target=data.net.value.target;
 check(data.pair?.ok===true&&pair?.project===target.parentProjectUuid&&pair.pcbUuid===target.uuid&&
  equal(pair.target,target)&&equal(pair.pcb,data.net.value.netlist)&&pair.schematic?.projectId===pair.project&&
  pair.schematic.version==='2.0.0'&&pair.pageCount===active.length&&active.some(p=>p.uuid===pair.pageUuid)&&
  pair.pages.every(p=>p.parent===sch.uuid)&&equal(pair.pages.map(p=>p.uuid).sort(),active.map(p=>p.uuid).sort()),
  '图纸、PCB 或原生网表不属于同一工程');
 const a=pair.pcb.components,b=pair.schematic.components,locations=new Map(),ids=new Map();
 for(const p of active)for(const t of p.parts){
  if(!locations.has(t.uid))locations.set(t.uid,[]);
  locations.get(t.uid).push({ref:t.ref,name:p.name});
 }
 const channelRefs=[];
 check(equal(Object.keys(a).sort(),Object.keys(b).sort()),'原理图与板上器件清单不一致');
 for(const [uid,c] of Object.entries(a)){
  const ref=c.props.Designator;
  check(!ids.has(ref)&&locations.has(uid)&&locations.get(uid).every(t=>t.ref===ref)&&
   ['Designator','Footprint','Device','Value'].every(k=>c.props[k]===b[uid].props[k]),'存在未确认的器件或封装 '+ref);
  ids.set(ref,uid);
  if(c.props['Channel ID']!==b[uid].props['Channel ID'])channelRefs.push(ref);
 }
 const {names,...summary}=comparePins(a,b);
 const checks=groups.map(g=>{
  const issues=[],controller=[],pages=new Set();
  for(const ref of g.refs){
   const uid=ids.get(ref);
   for(const p of locations.get(uid))pages.add(p.name);
   if(summary.differences.some(t=>t.ref===ref))issues.push(ref+' 引脚不一致');
  }
  for(const t of g.legs){
   for(const n of [t.terminal.net,t.sense.net,t.net])if(!names.has(n))issues.push(n+' 两端清单不一致');
   const pin=b[ids.get(t.chip)].pinInfoMap[t.pin];
   if(pin&&pin.net===names.get(t.net))controller.push(t.chip+'.'+t.pin+'　'+(pin.name||'无引脚名')+'　'+t.net+
     (t.net===pin.net?'':' ↔ '+pin.net));
  }
  return {inductor:g.inductor,ok:issues.length===0&&controller.length===2,issues,controller,pages:[...pages].sort()};
 });
 const holes=['PTH_Through','NPTH_Through'].flatMap(k=>drillFile(inspection.files.get('Drill_'+k+'.DRL'),k));
 const headers=[];
 for(const ref of new Set(summary.differences.filter(t=>!t.pcb&&t.num==='2').map(t=>t.ref))){
  const uid=ids.get(ref),rows=inspection.proof.state.rows.filter(o=>o.ref===ref);
  const h=headerConflict(b[uid],a[uid],rows,inspection.index.origin,holes);
  if(h)headers.push({...h,pages:locations.get(uid).map(t=>t.name)});
 }
 return {...summary,channels:channelRefs.length,channelRefs,components:ids.size,active:active.length,deleted:sch.pages.length-active.length,
  source:sch.digest,groups:checks,headers};
}
export function linkPage(report){
 const {source,drc,ratlines,sheets,headerPreview,mirror,originalHeaders,verified}=report;
 const raw=JSON.stringify({source,drc,ratlines,sheets,headerPreview,mirror,originalHeaders,verified}).replaceAll('<','\\u003c');
 return readFileSync(new URL('sense-link.html',import.meta.url),'utf8').replace('/*DATA*/',()=>raw);
}
