// Narrow readback for KiCad 10's metric, absolute Gerber X2 and Excellon
// export. Not a general CAM reader. Unsupported output must stop the proof.
import {isDeepStrictEqual as same} from 'node:util'
import {readKiCad,children,requireValue as check} from './kicad-stack.mjs'

const list=src=>src.trim().split(/\r?\n/).map(s=>s.trim())
const key=(...v)=>JSON.stringify(v)
function match(actual,expected,label){
 const a=actual.sort(),e=expected.sort()
 check(same(a,e),label+' 不匹配，读回 '+a.length+' / 预期 '+e.length)
}
const nm=x=>Math.round(x*1e6)
const point=([x,y])=>[nm(x),nm(-y)]
const trace=(net,w,a,b)=>key(net,w,...[a,b].sort((p,q)=>p[0]-q[0]||p[1]-q[1]))
const copper=(i,n)=>'Copper,L'+(i+1)+','+(i===0?'Top':i===n-1?'Bot':'Inr')

export function confirmRefill(previous,saved){
 const a=readKiCad(previous),b=readKiCad(saved)
 const records=m=>m.board.slice(1).map(t=>JSON.stringify(t[0]==='zone'?
  t.filter(v=>!Array.isArray(v)||v[0]!=='filled_polygon'):t))
 // Only the derived fill cache and the record order may change.
 match(records(a),records(b),'独立保存后除铺铜缓存之外的板图记录')
 check(b.zones.some(z=>children(z,'filled_polygon').length),'保存后未找到铺铜几何')
 return b
}

export function verifyPlot(model,index,src){
 const layer=model.order[index],header='%TF.FileFunction,'+copper(index,model.order.length)+'*%'
 const rows=list(src)
 const exactly=x=>rows.filter(s=>s===x).length===1
 check(layer&&[header,'%FSLAX46Y46*%','%MOMM*%','%TF.FilePolarity,Positive*%','%LPD*%'].every(exactly)&&
  rows.at(-1)==='M02*'&&rows.filter(t=>/^%TF.FileFunction,|^%FS|^%MO|^%LP/.test(t)).length===4,
  '不支持的 Gerber 格式或铜层标记 '+layer)
 const tools=new Map(),viaPads=[],segments=[]
 let attribute,tool,net,from,area=false,macro=false
 for(const row of rows){
  // Ignore pad macro geometry. Conductor and via apertures must be circles.
  if(macro){if(row.endsWith('%'))macro=false;continue}
  if(row.startsWith('%AM')){macro=!row.endsWith('%');continue}
  if(row.startsWith('%TA.AperFunction,')){attribute=row.slice(17,-2).split(',')[0];continue}
  if(row.startsWith('%ADD')){
   const m=row.match(/^%ADD(\d+)([^,*]+)(?:,([^*]+))?\*%$/)
   check(m&&!tools.has(m[1]),'Gerber 光圈定义重复或损坏')
   const proof=['Conductor','ViaPad'].includes(attribute)
   if(proof)check(m[2]==='C'&&/^\d+(?:\.\d{1,6})?$/.test(m[3])&&+m[3]>0,'未支持的走线或孔环光圈')
   tools.set(m[1],{kind:attribute,width:proof?nm(+m[3]):0})
   continue
  }
  if(row==='%TD*%'){attribute=net=undefined;continue}
  if(row==='%TD.AperFunction*%'){attribute=undefined;continue}
  if(row==='%TD.N*%'){net=undefined;continue}
  if(row.startsWith('%TO.N,')){
   net=row.slice(6,-2).replace(/\\u([0-9a-fA-F]{4})/g,(_,n)=>String.fromCharCode(parseInt(n,16)))
   continue
  }
  if(/^D\d+\*$/.test(row)){
   tool=tools.get(row.slice(1,-1))
   check(tool,'未知 Gerber 光圈')
   from=undefined
   continue
  }
  if(row==='G36*'){check(!area,'叠加的 Gerber 区域');area=true;from=undefined;continue}
  if(row==='G37*'){check(area,'Gerber 区域未配对');area=false;continue}
  if(area)continue
  const m=row.match(/^X(-?\d+)Y(-?\d+)D0([123])\*$/)
  if(!m){
   check(!/^(?:[XYIJ]|G0?[23](?:\*|[XYIJ])|%(?:SR|LM|LS|LR|MI|OF|SF|AB|AS|IP))|D0[123]\*$/.test(row),
    '铜层含不支持的插补、变换或坐标 '+layer)
   continue
  }
  const q=[+m[1],+m[2]]
  check(q.every(Number.isSafeInteger)&&tool,'缺少光圈或坐标溢出')
  if(m[3]==='1'){
   check(from&&net&&tool.kind==='Conductor','非预期的 Gerber 描线 '+layer)
   segments.push(trace(net,tool.width,from,q))
  }else if(m[3]==='3'&&tool.kind==='ViaPad'){
   check(net,'孔环缺少网络')
   viaPads.push(key(net,tool.width,q))
  }
  from=q
 }
 check(!area&&!macro,'Gerber 缺失结尾')
 match(segments,model.segments.filter(t=>t.layer===layer).map(t=>
   trace(t.net,nm(t.width),point(t.a),point(t.z))),layer+' 走线曝光')
 match(viaPads,model.vias.filter(v=>v.layers.includes(layer)).map(v=>
   key(v.net,nm(v.size),point(v.at))),layer+' 过孔焊环')
 return {layer,tracks:segments.length,viaPads:viaPads.length}
}

export function verifyDrills(model,drills){
 // Decimal Excellon exports millimetres to 3 places. Accept only the
 // closest micron (either rounding of an exact half). Gerber stays exact.
 const holes=model.vias.map(t=>({span:key(model.order.indexOf(t.layers[0])+1,
  model.order.indexOf(t.layers.at(-1))+1,nm(t.drill)),at:point(t.at)}))
 const groups=new Set(),bins=new Map()
 const cell=([x,y])=>[Math.floor(x/1000),Math.floor(y/1000)]
 for(const h of holes){
  const id=key(h.span,...cell(h.at))
  if(!bins.has(id))bins.set(id,[])
  bins.get(id).push(h)
 }
 let maxOffsetNm=0,matched=0
 for(const src of drills){
  const rows=list(src)
  const functions=rows.filter(s=>s.startsWith('; #@! TF.FileFunction,'))
  const m=functions[0]?.match(/,Plated,(\d+),(\d+),(PTH|Blind|Buried)$/)
  check(functions.length===1&&rows[0]==='M48'&&rows.at(-1)==='M30'&&rows.includes('METRIC')&&
    rows.includes('G90')&&!rows.some(t=>/^(G91|INCH|M72)/.test(t)),'不支持的钻孔格式')
  if(!m){
   check(functions[0].includes('NonPlated,')&&!src.includes('ViaDrill'),'未知钻孔文件')
   continue
  }
  const [i,j]=[+m[1],+m[2]],type=i===1&&j===model.order.length?'PTH':
    i===1||j===model.order.length?'Blind':'Buried'
  check(i>=1&&i<j&&j<=model.order.length&&!groups.has(key(i,j))&&m[3]===type,'重复孔层或钻孔跨度不符')
  groups.add(key(i,j))
  const tools=new Map()
  let isVia,tool
  for(const row of rows){
   if(row.startsWith('; #@! TA.AperFunction,')){
    check(row.endsWith(',ViaDrill')||row.endsWith(',ComponentDrill'),'未知钻孔工具类型')
    isVia=row.endsWith(',ViaDrill')
    continue
   }
   const def=row.match(/^T(\d+)C(\d+(?:\.\d+)?)$/)
   if(def){
    check(isVia!==undefined&&!tools.has(def[1])&&+def[2]>0,'钻头直径或用途不符')
    tools.set(def[1],{via:isVia,drill:nm(+def[2])})
    isVia=undefined
    continue
   }
   if(/^T\d+$/.test(row)){
    tool=tools.get(row.slice(1))
    check(tool,'钻头选择无效')
    continue
   }
   if(row==='M30'||row==='G05'||row.startsWith(';'))continue
   if(!tool){check(!/^[XYT]/.test(row),'钻孔缺少钻头');continue}
   if(!tool.via)continue
   const p=row.match(/^X(-?\d+(?:\.\d{1,3})?)Y(-?\d+(?:\.\d{1,3})?)$/)
   check(p,'不支持的过孔钻孔坐标')
   const at=[nm(+p[1]),nm(+p[2])],span=key(i,j,tool.drill),[x,y]=cell(at)
   const hits=[]
   for(const dx of [-1,0])for(const dy of [-1,0]){
    for(const h of bins.get(key(span,x+dx,y+dy))??[]){
     const delta=Math.max(...at.map((n,k)=>Math.abs(n-h.at[k])))
     if(delta<=500)hits.push({h,delta})
    }
   }
   check(hits.length===1&&!hits[0].h.seen,'过孔孔径、坐标或跨度不符，或存在重复孔')
   hits[0].h.seen=true
   maxOffsetNm=Math.max(maxOffsetNm,hits[0].delta)
   matched++
  }
 }
 check(holes.length===matched,'过孔钻孔缺失')
 return {platedSpans:groups.size,drills:matched,maxAxisOffsetUm:maxOffsetNm/1000}
}

export function verifyCAM(model,files){
 check(!model.arcs&&model.order.length===10,'目前只核对十层直线板')
 const jobs=[...files.keys()].filter(n=>n.endsWith('.gbrjob'))
 check(jobs.length===1,'制版清单缺失或重复')
 const job=JSON.parse(files.get(jobs[0]))
 const layers=job.FilesAttributes.filter(t=>t.FileFunction.startsWith('Copper,'))
 check(job.GeneralSpecs.LayerNumber===model.order.length&&layers.length===model.order.length&&
  new Set(layers.map(t=>t.Path)).size===layers.length,'制版清单铜层不符')
 const plots=model.order.map((_,i)=>{
  const name=layers.find(t=>t.FileFunction===copper(i,layers.length))?.Path
  check(name&&files.has(name),'制版清单引用的铜层不存在')
  return verifyPlot(model,i,files.get(name))
 })
 const drills=verifyDrills(model,[...files].filter(([n])=>n.endsWith('.drl')).map(([,src])=>src))
 return {...drills,plots,tracks:plots.reduce((n,p)=>n+p.tracks,0),viaPads:plots.reduce((n,p)=>n+p.viaPads,0)}
}
