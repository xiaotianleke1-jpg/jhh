// A converted 16-pin mechanical symbol with six independent GND trees.
// Keep the old symbol intact. Bind only selected instances to a local copy.
import {isDeepStrictEqual as eq} from 'node:util';
import {sha} from './copper.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const one=(items,label)=>{check(items.length===1,label+' 缺失或不唯一');return items[0]};
const type=(a,key)=>a.filter(t=>t.h.type===key);
const attrs=(a,id)=>a.filter(t=>t.h.type==='ATTR'&&t.v.parentId===id);
const attr=(a,id,key)=>one(attrs(a,id).filter(t=>t.v.key===key),key);
const free=t=>t.v.locked===false&&!t.v.groupId;
const same=(x,y)=>Math.abs(x-y)<.001;
const format=(h,v)=>JSON.stringify(h)+'||'+JSON.stringify(v)+'|';
const nums=Array.from({length:16},(_,i)=>String(i+1));
const points=[...Array.from({length:6},(_,i)=>[-10,-10*(i+1),0]),
 [10,-80,90],[20,-80,90],[30,-80,90],...Array.from({length:6},(_,i)=>[50,-60+10*i,180]),[20,10,270]];
const kept=[6,8,10,16]; // left, bottom, right, top
export function groundPage(sch){
 const hits=sch?.pages.filter(p=>!p.deleted&&p.parts.some(t=>/^MH\d+$/.test(t.ref))&&
  sch.files.some(f=>f.name===p.name&&f.text.includes('"Mounting Hole_0.1"')&&
   (f.text.includes('"GND_POWER.1"')||/"type":"COMPONENT"[^\n]*"partId":"Mounting Hole_0\.1"/.test(f.text))));
 return hits?.length===1?hits[0].uuid:undefined;
}
function documents(file){
 const docs=new Map(),rows=file.text.split('\n');
 let doc;
 for(const [i,line] of rows.entries()){
  if(!line.trim())continue;
  const j=line.indexOf('||');
  check(j>0&&!line.endsWith('\r'),'仅支持 LF 行尾的原始图页');
  const h=JSON.parse(line.slice(0,j)),body=line.slice(j+2).trim().replace(/\|$/,'');
  if(!body)continue;
  const v=JSON.parse(body);
  if(h.type==='DOCHEAD'){
   check(v.uuid&&!docs.has(v.uuid),'文档标识重复');
   doc={h,v,i,items:[]};docs.set(v.uuid,doc);
  }else doc.items.push({h,v,i});
 }
 return {docs,rows};
}
function lib(docs,id,kind){
 const doc=docs.get(id);
 check(doc?.v.docType===kind,'本地图页缺少 '+kind);
 return doc.items;
}
function checkSymbol(records){
 const part=one(type(records,'PART'),'安装孔子库');
 check(part.h.id==='Mounting Hole_0.1'&&part.v.title===part.h.id&&type(records,'PIN').length===16&&
  type(records,'ATTR').length===49&&records.every(t=>['CANVAS','PART','ATTR','CIRCLE','POLY','PIN','ELE_PLACEHOLDER','META'].includes(t.h.type)),
  '安装孔符号不是可识别的单部件模板');
 return points.map(([x,y,rotation],i)=>{
  const p=one(type(records,'PIN').filter(t=>t.v.x===x&&t.v.y===y),'原始引脚');
  const {v,h:{id}}=p;
  check(free(p)&&v.partId===part.h.id&&v.rotation===rotation&&v.length===10&&v.display&&v.pinShape==='NONE'&&
   v.yAxisDirection==='up'&&attrs(records,id).length===3&&attrs(records,id).every(free)&&
   attr(records,id,'NUMBER').v.value===nums[i]&&attr(records,id,'NAME').v.value===nums[i]&&
   attr(records,id,'Pin Type').v.value==='Passive','安装孔符号引脚方向、类型或编号异常');
  return id;
 });
}
function makeSymbol(docs,original,order,sch){
 const doc=docs.get(original),ids=checkSymbol(lib(docs,original,'SYMBOL'));
 const stem='MTH_GND_'+order,uuid=sha(sch.digest+'/symbol/'+order).slice(0,16);
 const title=sch.files.some(f=>f.text.includes('"'+stem+'.1"'))?stem+'_'+uuid.slice(0,8):stem,partId=title+'.1';
 check(!docs.has(uuid)&&!sch.files.some(f=>f.text.includes('"'+partId+'"')||f.text.includes(uuid)),'新符号标识冲突');
 const byId=new Map(kept.map((n,i)=>[ids[n-1],order[i]]));
 const rows=[format(doc.h,{...doc.v,uuid,version:sha(uuid).slice(0,32)})];
 for(const t of doc.items){
  const h={...t.h};let v={...t.v};
  if(h.type==='PIN'&&!byId.has(h.id))continue;
  if(h.type==='ATTR'&&ids.includes(v.parentId)){
   if(!byId.has(v.parentId))continue;
   if(['NUMBER','NAME'].includes(v.key))v.value=byId.get(v.parentId);
  }
  if(h.type==='META')v={...v,source:'',title};
  if(h.type==='PART'){v.title=partId;h.id=partId}
  if(v.partId)v.partId=partId;
  if(h.type==='ATTR'&&v.key==='Symbol')v.value=title;
  rows.push(format(h,v));
 }
 return {uuid,partId,rows};
}
function groundMark(docs,page,t){
 const {id}=t.h,props=attrs(page,id),device=attr(page,id,'Device').v.value;
 const d=one(type(lib(docs,device,'DEVICE'),'META'),'地符器件').v.attributes;
 const sym=lib(docs,d.Symbol,'SYMBOL'),part=one(type(sym,'PART'),'地符部件').h.id;
 const pin=one(type(sym,'PIN'),'地符端点').v;
 check(free(t)&&typeof t.v.isMirror==='boolean'&&[0,180].includes(t.v.rotation)&&t.v.yAxisDirection==='up'&&
  props.length===4&&props.every(free)&&attr(page,id,'Symbol').v.value===null&&
  (attr(page,id,'Name').v.value??d.Name)==='GND'&&attr(page,id,'Global Net Name').v.value===null&&
  part==='GND.1'&&one(type(sym,'META'),'接地符号').v.docType===18&&pin.x===0&&pin.y===0&&
  (t.v.partId===part||t.v.partId==='GND_POWER.1'&&d.Name==='GND_POWER'),'地符、地网或器件引用异常');
}
export function padOrder(pads,logical,actual,center){
 const sides=['left','bottom','right','top'];
 const found=new Map();
 check(pads.length===4&&logical.length===4&&actual.length===4,'需要四个实体焊盘');
 for(const p of pads){
  const {num,centerX:x,centerY:y}=p;
  const side=x===0&&y!==0?(y<0?'bottom':'top'):y===0&&x!==0?(x<0?'left':'right'):null;
  const a=one(actual.filter(t=>t.num===num),'原生焊盘');
  check(side&&!found.has(side)&&p.layerId===1&&!p.hole&&p.defaultPad.padType==='POLYGON'&&
   logical.includes(num)&&a.net==='GND'&&a.layer===1&&a.kind==='POLYGON'&&!a.hole&&
   same(center[0]+x,a.xy[0])&&same(center[1]+y,a.xy[1]),'实体接地焊盘与原理图封装位置不符');
  found.set(side,num);
 }
 const order=sides.map(k=>found.get(k)).join('');
 check(['3124','5467'].includes(order),'不支持的安装孔编号或方向');
 return order;
}

// Match the entire six-tree layout, including direction-independent
// segment endpoints. Prune only the two unused bottom leaves and the
// branches above the last retained left and right pins.
export function treeEdits(page,comp,validateMark){
 const {x,y}=comp.v,box=(a,b)=>a>=x-30&&a<=x+70&&b>=y-110&&b<=y+40;
 const parts=type(page,'COMPONENT').filter(t=>box(t.v.x,t.v.y));
 const lines=type(page,'LINE').filter(({v})=>Math.min(v.startX,v.endX)<=x+70&&Math.max(v.startX,v.endX)>=x-30&&
  Math.min(v.startY,v.endY)<=y+40&&Math.max(v.startY,v.endY)>=y-110);
 check(parts.length===7&&lines.length===28,'有额外元件、导线或缺少接地分支');
 const groups=new Set(),remove=[];
 const edge=(a,b,c,d)=>one(lines.filter(({v})=>{
  const p=[v.startX-x,v.startY-y,v.endX-x,v.endY-y];
  return eq(p,[a,b,c,d])||eq(p,[c,d,a,b]);
 }),'原图地线');
 for(const [a,b] of [[-30,-110],[70,-110],[10,-110],[20,-110],[30,-110],[20,40]]){
  const mark=one(parts.filter(t=>t.v.x===x+a&&t.v.y===y+b),'接地标记');
  validateMark(mark);
  const side=a===-30||a===70,main=side?edge(a,b,a,-60):edge(a,b,a,b>0?10:-80);
  const id=main.v.lineGroup,wire=one(type(page,'WIRE').filter(t=>t.h.id===id),'地线分组');
  const net=one(attrs(page,id),'导线网络属性');
  check(!groups.has(id)&&free(wire)&&free(net)&&net.v.key==='NET'&&net.v.value==='GND'&&!net.v.valueVisible&&
   type(page,'LINE').filter(t=>t.v.lineGroup===id).length===(side?12:1),'导线组复用、锁定或网络异常');
  groups.add(id);
  if(side){
   const end=a<0?-10:50;
   for(let j=-60;j<=-10;j+=10){
    const stub=edge(a,j,end,j);
    check(stub.v.lineGroup===id,'引脚跨导线组');
    if(j===-60)continue;
    const branch=edge(a,j,a,j-10);
    check(branch.v.lineGroup===id,'地线分支断开');
    remove.push(stub,branch);
   }
  }else if(a!==20)remove.push(mark,...attrs(page,mark.h.id),wire,net,main);
 }
 return remove;
}
export function groundSource(sch,pair,cam){
 const pageId=groundPage(sch),info=one(sch.pages.filter(p=>p.uuid===pageId),'安装孔图页');
 const file=one(sch.files.filter(f=>f.name===info.name),'图纸文件'),{rows,docs}=documents(file);
 const page=lib(docs,pageId,'SCH_PAGE'),{state}=cam.proof;
 const comps=type(page,'COMPONENT'),marks=comps.filter(t=>t.v.partId==='GND_POWER.1');
 const allIds=new Set(page.map(t=>t.h.id));
 check(page.length===allIds.size&&!type(page,'BUS').length,'图页记录重复或包含总线');
 const validate=t=>groundMark(docs,page,t);
 marks.forEach(validate);
 const symbols=new Map(),removed=new Set(),patches=new Map();
 const mounts=comps.filter(t=>t.v.partId==='Mounting Hole_0.1');
 const items=mounts.map(t=>{
  const id=t.h.id,uid=attr(page,id,'Unique ID').v.value,ref=attr(page,id,'Designator').v.value;
  const a=pair.schematic.components[uid],p=pair.pcb.components[uid],o=attr(page,id,'Symbol');
  const device=attr(page,id,'Device').v.value,original=a?.props.Symbol;
  const spec=one(type(lib(docs,device,'DEVICE'),'META'),'安装孔器件').v.attributes;
  check(/^MH\d+$/.test(ref)&&free(t)&&!t.v.isMirror&&t.v.rotation===0&&t.v.yAxisDirection==='up'&&eq(t.v.attrs,{})&&
   free(o)&&o.v.value===null&&a?.props.Designator===ref&&p?.props.Designator===ref&&
   a.props.Device===device&&p.props.Device===device&&spec.Symbol===original&&
   spec.Footprint===p.props.Footprint&&spec.Footprint===a.props.Footprint&&
   eq(Object.keys(a.pinInfoMap).sort(),[...nums].sort())&&nums.every(n=>a.pinInfoMap[n].net==='GND'&&
    a.pinInfoMap[n].number===n&&a.pinInfoMap[n].name===n)&&Object.values(p.pinInfoMap).every(pin=>pin.net==='GND'),
   '要求未锁定、原方向、全部接地的十六脚安装孔 '+ref);
  const host=one(state.host.filter(c=>c.uid===uid),'实体安装孔');
  const actual=state.rows.filter(c=>c.ref===ref);
  check(host.layer===1&&!host.locked&&host.angle===0&&host.fp===spec.Footprint&&host.ref===ref&&
   !state.idx.parts.get(host.id).v.pinSwapInfo,'安装孔翻转、旋转、锁定或换脚');
  const pads=type(lib(docs,spec.Footprint,'FOOTPRINT'),'PAD').map(t=>t.v);
  const order=padOrder(pads,Object.keys(p.pinInfoMap),actual,[host.x,host.y]);
  if(!symbols.has(order))symbols.set(order,{original,...makeSymbol(docs,original,order,sch)});
  check(symbols.get(order).original===original,'相同焊盘方向使用不同符号');
  const drop=treeEdits(page,t,validate);
  check(drop.length===36&&drop.every(a=>!removed.has(a.h.id)),'重复删除目标');
  for(const a of drop)removed.add(a.h.id);
  patches.set(ref,{t,o,drop});
  return {ref,uid,device,order,symbol:symbols.get(order).uuid,center:[t.v.x,t.v.y],
   pads:actual.map(a=>({num:a.num,xy:a.xy}))};
 }).sort((a,b)=>a.ref.localeCompare(b.ref,'en',{numeric:true}));
 check((items.length||marks.length)&&items.length===patches.size&&items.length===new Set(items.map(t=>t.uid)).size,'没有唯一可选实例');
 const markerIds=marks.map(t=>t.h.id).sort();
 const template={action:'repair-ground-symbols',sha256:state.b.digest,schematic:sch.digest,page:pageId,
  mounts:items.map(({ref,uid,order,symbol})=>({ref,uid,order,symbol})),groundMarks:markerIds,confirm:true};
 function apply(request){
  const selected=groundConsent(template,request);
  const next=rows.slice(),added=[],deleted=new Set();
  const set=(t,v)=>next[t.i]=format(t.h,v);
  for(const order of [...symbols.keys()].sort()){
   const uses=selected.filter(t=>t.order===order);
   if(!uses.length)continue;
   const sym=symbols.get(order);
   added.push(...sym.rows);
   for(const {ref} of uses){
    const {t,o,drop}=patches.get(ref);
    set(t,{...t.v,partId:sym.partId});set(o,{...o.v,value:sym.uuid});
    for(const r of drop){deleted.add(r.h.id);next[r.i]=JSON.stringify(r.h)+'|||'}
   }
  }
  for(const t of page)if(!deleted.has(t.h.id)){
   check(![t.v.parentId,t.v.lineGroup,t.v.groupId].some(k=>deleted.has(k)),'存在其他引脚或分组引用');
  }
  if(request.groundMarks.length)for(const m of marks)if(!deleted.has(m.h.id))set(m,{...m.v,partId:'GND.1'});
  next.splice(docs.get(pageId).i,0,...added);
  const files=sch.files.map(f=>f===file?{name:f.name,text:next.join('\n')}:f);
  const digest=sha(JSON.stringify([sch.folder,files.map(f=>[f.name,sha(f.text)])]));
  const resolved=markerIds.filter(id=>deleted.has(id)||request.groundMarks.length);
  return {candidate:{...sch,files,digest,groundPage:pageId},selected,resolved,correctedMarks:resolved.filter(id=>!deleted.has(id)).length};
 }
 const wires=new Set(type(page,'WIRE').map(t=>t.h.id));
 const orphans=Object.entries(Object.groupBy(type(page,'LINE').filter(t=>!wires.has(t.v.lineGroup)),t=>t.v.lineGroup))
  .map(([group,segments])=>({group,count:segments.length,start:[segments[0].v.startX,segments[0].v.startY]}));
 return {template,items,apply,orphans};
}
export function groundConsent(template,request){
 check(Array.isArray(request?.mounts)&&Array.isArray(request.groundMarks),'缺少安装孔或地符选择');
 const ids=new Set(request.mounts.map(t=>t?.uid));
 const mounts=template.mounts.filter(t=>ids.has(t.uid));
 const groundMarks=request.groundMarks.length?template.groundMarks:[];
 check((mounts.length||groundMarks.length)&&eq({...template,mounts,groundMarks},request),
  '板图、图页、焊盘编号、地符范围或确认不符');
 return mounts;
}
