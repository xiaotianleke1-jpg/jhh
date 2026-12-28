// Additional, job-local evidence for connectors on already placed boards.
// Do not teach general clearance solvers to treat a plated slot as solid copper.
import {isDeepStrictEqual as eq} from 'node:util'
import {mount,libraryOrigin} from './mount.mjs'
import {padGeometry} from './features.mjs'
import {plotStream,readArchive,drillFile} from './cam-files.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const single=(xs,msg)=>{check(xs.length===1,msg);return xs[0]}
const close=(a,b)=>Math.abs(a-b)<1e-5
const rounded=(x,y)=>close(x,y)||close(x,Math.round(y*10)/10)
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.001
const parallel=(a,b)=>Math.abs(Math.sin((a-b)*Math.PI/180))<.0001
const value=row=>JSON.parse(row.slice(row.indexOf('||')+2).trim().replace(/\|$/,''))
function documents(b){
 const docs=[]
 for(const row of b.rows)if(row.trim()){
  const {id,type}=JSON.parse(row.slice(0,row.indexOf('||')))
  if(type==='DOCHEAD'){
   const {docType,uuid}=value(row)
   docs.push({docType,uuid,rows:[]})
  }else if(['CANVAS','META','COMPONENT','ATTR','PAD','PAD_NET'].includes(type))
   docs.at(-1).rows.push({id,type,v:value(row)})
 }
 return (kind,id)=>single(docs.filter(t=>t.docType===kind&&t.uuid===id),'文档缺失或重复 '+kind).rows
}
export function padFlashes(text){
 const stream=plotStream(text).commands
 const split=stream.split('G04 Pad Start*'),tail=split[1]?.split('G04 Pad End*')
 check(split.length===2&&tail.length===2&&!stream.includes('%LP')&&
  stream.includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*'),'焊盘曝光段或极性异常')
 const result=[]
 let tool
 for(const row of tail[0].trim().split('\n')){
  const t=/^SELECT ([CRO]),(\d+(?:\.\d+)?)(?:X(\d+(?:\.\d+)?))?$/.exec(row)
  if(t){
   check((t[1]==='C')===!t[3],'未知焊盘光圈')
   tool={shape:t[1],width:+t[2]/.0254,height:+(t[3]??t[2])/.0254};continue
  }
  const p=/^G01X(-?\d+)Y(-?\d+)D03\*$/.exec(row)
  check(p&&tool,'需独立的圆形、矩形或椭圆焊盘曝光')
  result.push({...tool,xy:[+p[1]/2540,+p[2]/2540]})
 }
 return result
}
function load(b,data){
 const doc=documents(b),board=doc('PCB',b.uuid)
 const canvas=single(board.filter(t=>t.type==='CANVAS'),'板原点不唯一').v
 const origin=[canvas.originX,canvas.originY]
 check(origin.every(Number.isFinite),'板原点无效')
 const files=readArchive(data.cam,data.net.value.target)
 const plated=drillFile(files.get('Drill_PTH_Through.DRL'),'PTH_Through')
 const copper=new Map()
 for(const [layer,type] of b.layers){
  check(type!=='PLANE','不支持负片')
  if(!['TOP','BOTTOM','SIGNAL','INTERNAL'].includes(type))continue
  const name=layer===1?'TopLayer.GTL':layer===2?'BottomLayer.GBL':'InnerLayer'+(layer-14)+'.G'+(layer-14)
  copper.set(layer,padFlashes(files.get('Gerber_'+name)))
 }
 check(copper.has(1)&&copper.has(2)&&copper.size===[...files.keys()].filter(k=>/\.(GTL|GBL|G\d+)$/.test(k)).length,'铜层清单不符')
 return {doc,board,origin,plated,copper}
}
export function checkBarrel(v,p,xy,angle,holes){
 const {width:w,height:h,padType}=v.defaultPad
 const hole=v.hole,slot=hole?.holeType==='SLOT'
 check(v.layerId===12&&v.plated===true&&p.plated===true&&!p.dx&&!p.dy&&!v.padOffsetX&&!v.padOffsetY&&
  hole&&(slot||hole.holeType==='ROUND')&&Number.isFinite(hole.width)&&Number.isFinite(hole.height)&&
  hole.width>0&&hole.height>0&&Number.isFinite(v.relativeAngle)&&close(p.holeAngle,v.relativeAngle),
  '需要居中且明确镀铜的通孔')
 const diameter=Math.min(hole.width,hole.height),length=Math.max(hole.width,hole.height)
 const axis=v.relativeAngle+(hole.width<hole.height?90:0)
 if(slot){
  check(length>diameter&&padType==='OVAL'&&parallel(axis,w<h?90:0)&&
   diameter<Math.min(w,h)&&length<Math.max(w,h)&&p.hole?.[0]==='SLOT'&&close(p.hole[1],diameter)&&
   close(p.hole[2],length)&&p.hole.length===3,'槽孔与椭圆焊盘方向或尺寸不符')
 }else check(length===diameter&&diameter<Math.min(w,h)&&p.hole?.[0]==='ROUND'&&
  p.hole.length===2&&close(p.hole[1],diameter),'圆孔尺寸不符')
 const d=single(holes.filter(t=>near(t.xy,xy)),'镀铜钻孔中心不唯一 '+p.id)
 check(d.slot===slot&&Math.abs(d.diameter-diameter)<.001&&Math.abs(d.length-length)<.001&&
  (!slot||parallel(d.angle,angle+axis)),'镀铜钻孔尺寸或方向不符 '+p.id)
 return {slot,diameter,length,axis:slot?(angle+axis+360)%180:0}
}
function component(b,data,audit,ctx,c){
 const {doc,board,origin,plated,copper}=ctx
 const by=(type,id)=>board.filter(t=>t.type===type&&(id===undefined||t.id===id))
 const instance=single(by('COMPONENT',c.id),'实例缺失或重复').v
 check(instance.layerId===1&&c.layer===1&&!instance.pinSwap&&!Object.keys(instance.layerIdReplacements??{}).length&&
  instance.attrs?.['Unique ID']===c.uid&&close(c.x,instance.x)&&close(c.y,instance.y)&&
  close((c.angle-(instance.angle??0))%360,0),'封装有换脚、镜像或实例坐标差异')
 const attr=key=>by('ATTR').filter(t=>t.v?.parentId===c.id&&t.v.key===key)
 const device=single(attr('Device'),'器件库引用不唯一').v.value
 const fp=attr('Footprint'),meta=single(doc('DEVICE',device).filter(t=>t.type==='META'),'器件属性不唯一').v
 check(device&&c.fp&&meta.attributes?.Footprint===c.fp&&(!fp.length||single(fp,'封装引用重复').v.value===c.fp)&&
  single(attr('Designator'),'位号不唯一').v.value===c.ref,'设备或板上封装引用不一致')
 const pair=data.pair.value
 const records=[pair.schematic,pair.pcb,data.net.value.netlist].map(m=>m.components[c.uid])
 check(records.every(row=>row?.props?.Designator===c.ref&&row.props.Footprint===c.fp&&row.props.Device===device),
  '逻辑记录与封装不一致')
 const library=doc('FOOTPRINT',c.fp),zero=libraryOrigin(library),parts=library.filter(t=>t.type==='PAD')
 const links=by('PAD_NET').map(t=>({...t,k:JSON.parse(t.id)})).filter(t=>t.k[1]===c.id)
 check(parts.length&&new Set(parts.map(t=>t.id)).size===parts.length&&links.length===parts.length&&
  parts.length===c.pads.length&&parts.length===c.map.length,'封装焊盘数与引脚映射不符')
 const pins=audit.rows.filter(t=>t.ref===c.ref)
 const known=b.features.filter(t=>t.componentId===c.id),extra=[],proof=[]
 for(const {id,v} of parts){
  const num=String(v.num),label=c.ref+'.'+num
  const p=single(c.pads.filter(p=>p.id===c.id+id),'原生实体焊盘不唯一')
  const pin=single(pins.filter(q=>q.label===label),'逻辑引脚不唯一 '+label)
  const link=single(links.filter(t=>eq(t.k,['PAD_NET',c.id,num,id])),'缺少唯一物理引脚映射')
  const mapped=single(c.map.filter(m=>m.primitiveId===id),'原生映射不唯一')
  check(p.parent===c.id&&p.num===num&&p.net===link.v.padNet&&mapped.net===p.net&&mapped.padNumber===num&&
   pin.schematic===p.net&&pin.pcb===p.net&&records.every(m=>m.pinInfoMap[num]?.number===num&&
   m.pinInfoMap[num].net===p.net),'同号焊盘的网名或编号不符 '+label)
  const center=mount([v.centerX,v.centerY],instance,zero),angle=(instance.angle??0)+(v.padAngle??0)
  const {padType,width:w,height:h}=v.defaultPad
  check(v.layerId===p.layer&&[1,12].includes(p.layer)&&p.pad[0]===padType&&rounded(p.x,center[0])&&
   rounded(p.y,center[1])&&rounded(p.pad[1],w)&&rounded(p.pad[2],h)&&angle%90===0&&parallel(p.angle,angle),
   '实体焊盘位置、形状或角度不符 '+label)
  const xy=center.map((t,i)=>t-origin[i])
  const barrel=p.layer===12?checkBarrel(v,p,xy,angle,plated):null
  check(barrel||!v.hole&&!p.hole,'贴片焊盘有孔')
  const shape=({OVAL:'O',RECT:'R',ELLIPSE:'C'})[padType]
  const [width,height]=angle%180===0?[w,h]:[h,w]
  const layers=p.layer===12?[...copper.keys()]:[p.layer]
  for(const layer of layers){
   const f=single(copper.get(layer).filter(t=>near(t.xy,xy)),'焊盘曝光不唯一 '+label)
   check(f.shape===shape&&Math.abs(f.width-width)<.001&&Math.abs(f.height-height)<.001,'铜层曝光与封装不符 '+label)
  }
  const name=c.id+'/'+id,old=known.filter(t=>t.id===name)
  if(old.length)check(old.length===1&&eq(old[0].center,center)&&old[0].net===p.net&&old[0].mapped&&old[0].label===label,
   '本地焊盘与映射不符')
  else{
   check(barrel,'缺少可验证的通孔')
   // The outer copper outline is used only for net contact in topology().
   // Drill type, containment and metalization were proved independently.
   const geometry=padGeometry({...v,hole:null},center,angle)
   extra.push({...geometry,kind:'PAD',id:name,label,net:p.net,layer:null,center,componentId:c.id,pinNumber:num,mapped:true})
  }
  proof.push({id:p.id,label,local:id,center,net:p.net,layer:p.layer,layers,barrel,width,height,shape,recovered:!old.length})
 }
 check(pins.every(t=>proof.some(q=>q.label===t.label))&&known.length+extra.length===parts.length&&extra.length,
  '焊盘与逻辑引脚覆盖不全')
 return {ref:c.ref,device,footprint:c.fp,inherited:!fp.length,proof,extra}
}
export function connectorEvidence(b,data,audit){
 const refs=[...new Set(audit.issues.map(t=>t.ref))],ok=[],failed=[]
 if(refs.length){
  let ctx
  try{ctx=load(b,data)}catch(e){return {ok,failed:refs.map(ref=>({ref,reason:e.message}))}}
  for(const ref of refs){
   try{
    const comp=single(data.pads.value.components.filter(t=>t.ref===ref),'重复位号')
    ok.push(component(b,data,audit,ctx,comp))
   }catch(e){failed.push({ref,reason:e.message})}
  }
 }
 return {ok,failed}
}
