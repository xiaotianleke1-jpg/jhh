import {readFileSync} from 'node:fs';
export function copperPage(review,preview,verified){
 const {regions,report,b,audit}=review;
 const request=preview?.request,points=[],origin=audit.origin;
 if(request||verified){
  const net=request?.net??verified.items[0],land=request?.land??verified.items[1];
  const point=b.features.find(t=>t.label===land&&t.net===net);
  points.push({name:net+' · '+land,center:request?.to??verified?.branch.to??point.center,span:530,net});
 }
 for(const g of report.groups){
  const h=g.holes[0],center=h.xy.map((n,i)=>n+origin[i]);
  points.push({name:g.ref+' · '+h.net,net:h.net,center,span:360,ref:g.ref});
 }
 if(!points.length)points.push({name:'板图原点',center:origin,net:null,span:1800});
 const layers=[...regions].map(([id,rs])=>({id,areas:rs.map(r=>({path:r.path,net:r.net,count:r.vias.length}))}));
 const traces=b.shapes.map(t=>({layer:t.layer,net:t.net,a:t.a,b:t.b,r:t.r,h:t.value.holeDiameter}));
 const pads=b.features.filter(t=>['PAD','FP_VIA'].includes(t.kind)).map(t=>({
  layer:t.layer,net:t.net,a:t.a,b:t.b,r:t.r,vertices:t.vertices,label:t.label,
  fp:audit.details.embedded.find(v=>v.component+'/'+v.local===t.id)?.diameter}));
 const payload=JSON.stringify({report,layers,traces,pads,points,request,verified,origin,
  rat:request?audit.status.rats[0]:undefined}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./copper-page.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
