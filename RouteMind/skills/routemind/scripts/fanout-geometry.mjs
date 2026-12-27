// Shared clearance and edit restrictions for pad escape and plane recovery.
import {isDeepStrictEqual as eq} from 'node:util';
import {lineDistance,protectedRoute} from './copper.mjs';
import {hit,separation} from './features.mjs';
import {doglegs} from './via-move.mjs';

const check=(ok,m)=>{if(!ok)throw Error(m)};
const round=x=>+x.toFixed(4),roundPoint=p=>p.map(round);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const length=ts=>ts.reduce((s,t)=>s+dist(t.a,t.b),0);
const gap=(p,q)=>lineDistance(p.a,p.b,q.a,q.b)-p.r-q.r;
const sameLayer=(p,q)=>p.via||q.via||p.layer===q.layer;
const near=(a,b)=>dist(a,b)<.0002;
const line=(net,layer,width,a,b)=>({net,layer,a,b,r:width/2,via:false});
const limits={clearanceMil:6,edgeMarginMil:12,keepoutMarginMil:12,protectNets:[]};
const drill=t=>t.value.holeDiameter;
const around=(a,r)=>t=>t.left<=a[0]+r&&t.right>=a[0]-r&&t.low<=a[1]+r&&t.high>=a[1]-r;
const segment=(a,q,w,layer,net)=>doglegs(a,q).map(p=>p.slice(1).map((v,i)=>line(net,layer,w,p[i],v)));
const relocated=(v,p)=>({...v,a:p,b:p,left:p[0]-v.r,right:p[0]+v.r,low:p[1]-v.r,high:p[1]+v.r});
const touches=(a,b)=>sameLayer(a,b)&&gap(a,b)<.001;
function active(b,t){
 return t&&t.value.locked===false&&!t.value.groupId&&!t.value.partitionId&&!t.value.ruleName&&
  !protectedRoute(b,t,limits)&&(t.via?t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length&&
  t.value.topSolderExpansion===null&&t.value.bottomSolderExpansion===null&&!t.value.propagationDelay:
  t.type==='LINE'&&t.r*2>=5&&t.r*2<=16);
}
function clears(a,p,allowed){
 if(p.kind==='PAD'&&p.net===a.net){
  if(!a.via&&allowed.has(p))return true;
  return !a.via&&p.layer!==null&&p.layer!==a.layer||separation(a,p,lineDistance)>=2;
 }
 return hit(a,p,limits,lineDistance,true)===undefined;
}
function conflict(a,t){
 if(!sameLayer(a,t))return false;
 if(a.via&&t.via&&dist(a.a,t.a)-(drill(a)+drill(t))/2<11.811-1e-7)return true;
 if(a.net===t.net)return a.via&&t.via&&gap(a,t)<6-1e-7;
 return gap(a,t)<(a.via||t.via?6:8)-1e-7;
}
function planeMembership(review,id){
 const result=[];
 for(const [layer,regions] of review.regions)for(const r of regions){
  if(r.vias.some(v=>v.id===id))result.push({layer,net:r.net,ids:r.vias.map(t=>t.id).sort()});
 }
 return result;
}
function guardNet(ctx,net,planeOK=false){
 const {b,planes,selectors,design}=ctx,n=b.nets.get(net);
 const sel=selectors.get(JSON.stringify(['RULE_SELECTOR',['NET',net]]));
 // Via dimensions never change. Only a size selector and direct copper
 // connections can coexist with the default track/clearance rules here.
 const known=Object.entries(sel?.ruleKeyValue??{}).every(([k,name])=>{
  const value=ctx.rules.get(JSON.stringify(['RULE',k,name]))?.ruleContext;
  if(!value)return false;
  if(k==='RADIUS')return b.shapes.filter(t=>t.via&&t.net===net).every(t=>
   t.r>=value.minRadius&&t.r<=value.maxRadius&&drill(t)/2>=value.minInner&&drill(t)/2<=value.maxInner);
  return k==='COPPER'&&planeOK&&['sglPad','mulPad','track'].every(p=>value[p]?.isOpen&&
   value[p].content.length&&value[p].content.every(c=>c.connType==='DIRECT'));
 });
 check(net&&n&&!n.differentialName&&!n.equalLengthGroupName&&!b.specialNets.has(net)&&
  (planeOK||!planes.has(net))&&(!sel||!sel.parent&&known&&eq(sel.copperValue,{})&&eq(sel.innerPlaneValue,{}))&&
  eq(design.netRule[net]?.ruleMap,{TrackPhysics:''}),'专用规则、铺铜或受保护网络 '+net);
}

export {check,round,roundPoint,dist,length,gap,near,line,drill,around,segment,relocated,touches,
 active,clears,conflict,planeMembership,guardNet};
