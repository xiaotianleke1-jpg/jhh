// Read KiCad 10 board data only. Keep exact character spans so a local
// exercise can delete or append entire records without reserializing a board.
import {createHash} from 'node:crypto'

export const digest=text=>createHash('sha256').update(text).digest('hex')
export const requireValue=(ok,message)=>{if(!ok)throw Error(message)}
const check=requireValue
export const children=(node,key)=>node.filter(v=>Array.isArray(v)&&v[0]===key)
export function get(node,key,optional=false){
  const a=children(node,key)
  check(a.length===1||optional&&!a.length,'字段缺失或重复 '+key)
  return a[0]
}
export const prop=(node,key,optional=false)=>get(node,key,optional)?.[1]
export const num=s=>{
  check(typeof s==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)&&
    Number.isFinite(+s)&&Math.abs(+s)<1e6,'无法读取 KiCad 数值')
  return Number(s)
}
export const xy=(node,key)=>{
  const t=get(node,key)
  check(t.length>=3&&(t.length===3||key==='at'&&t.length===4),'二维坐标字段无效 '+key)
  return t.slice(1,3).map(num)
}
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
export const round=x=>+x.toFixed(6)

export function sexpr(text){
  check(typeof text==='string'&&text.length<=64*1024*1024&&!text.includes('\uFFFD'),'PCB 文件过大或编码异常')
  const pattern=/\s+|;[^\r\n]*|[()]|"(?:[^"\\]|\\[\s\S])*"|[^\s()";]+/gy
  const root=[],stack=[root]
  let pos=0,tokens=0
  while(pos<text.length){
    const match=pattern.exec(text)
    check(match&&++tokens<=4000000,'KiCad 文件过大或表达式损坏')
    const word=match[0],parent=stack.at(-1)
    pos=pattern.lastIndex
    if(word==='('){
      check(stack.length<96,'层级过深')
      const list=[]
      list.start=match.index
      parent.push(list)
      stack.push(list)
    }else if(word===')'){
      check(stack.length>1&&typeof parent[0]==='string','未配对的括号')
      parent.end=pos
      stack.pop()
    }else if(word.startsWith('"')){
      parent.push(word.slice(1,-1).replace(/\\([\s\S])/g,(_,ch)=>({n:'\n',r:'\r',t:'\t','"':'"','\\':'\\'}[ch]??'\\'+ch)))
    }else if(!/^[\s;]/.test(word))parent.push(word)
  }
  check(stack.length===1&&root.length===1&&Array.isArray(root[0]),'需要一个完整的 KiCad 文档')
  return root[0]
}

// Do not sort by layer number. KiCad 10 assigns numeric ID 2 to B.Cu.
export function readKiCad(src){
  const board=sexpr(src)
  check(board[0]==='kicad_pcb'&&/^10\./.test(prop(board,'generator_version')),'目前只读取 KiCad 10 PCB')
  const list=get(board,'layers').slice(1).filter(t=>typeof t[1]==='string'&&t[1].endsWith('.Cu'))
  const order=list.map(t=>t[1])
  check(order.length===10&&order.every((s,i)=>s===(i===0?'F.Cu':i===9?'B.Cu':'In'+i+'.Cu'))&&
    list.every(t=>Array.isArray(t)&&Number.isInteger(num(t[0]))&&num(t[0])>=0)&&
    new Set(list.map(t=>num(t[0]))).size===10,'需要不重复的十个物理铜层')
  const setup=get(board,'setup'),stack=get(setup,'stackup')
  const physical=children(stack,'layer').filter(t=>['copper','core','prepreg'].includes(prop(t,'type')))
  check(physical.length===19&&physical.every((t,i)=>(i%2?prop(t,'type')!=='copper':
    prop(t,'type')==='copper'&&t[1]===order[i/2])&&num(prop(t,'thickness'))>0),'物理叠层、铜层名称或厚度不匹配')
  const seen=new Set()
  const common=node=>{
    const id=prop(node,'uuid'),net=prop(node,'net',true)??''
    check(typeof id==='string'&&id&&!seen.has(id)&&typeof net==='string','走线 UUID 缺失、重复或网络无效')
    seen.add(id)
    return {id,net,node}
  }
  const segments=children(board,'segment').map(node=>{
    const a=xy(node,'start'),z=xy(node,'end'),layer=prop(node,'layer'),width=num(prop(node,'width'))
    check(distance(a,z)>0&&order.includes(layer)&&width>0&&
      [...a,...z,width].every(x=>x===round(x)),'线段坐标、宽度或层无效')
    return {...common(node),a,z,layer,width}
  })
  const vias=children(board,'via').map(node=>{
    const span=get(node,'layers').slice(1),depth=span.map(l=>order.indexOf(l)).sort((a,b)=>a-b)
    const type=typeof node[1]==='string'?node[1]:'through'
    const at=xy(node,'at'),size=num(prop(node,'size')),drill=num(prop(node,'drill'))
    check(depth.length===2&&depth[0]>=0&&depth[1]>depth[0]&&drill>0&&size>drill&&
      [...at,size,drill].every(x=>x===round(x)),'无效的过孔跨度或孔径')
    const full=depth[0]===0&&depth[1]===order.length-1
    check(type==='through'?full:type==='micro'?depth[1]===depth[0]+1:
      ['blind','buried'].includes(type)&&!full,'孔型与跨层不符')
    return {...common(node),type,at,size,drill,layers:order.slice(depth[0],depth[1]+1)}
  })
  return {hash:digest(src),board,order,physical,segments,vias,arcs:children(board,'arc').length,
    footprints:children(board,'footprint'),zones:children(board,'zone')}
}

export function layerAudit(m){
  const spans=new Map()
  for(const v of m.vias){
    const key=[v.type,v.layers[0],v.layers.at(-1)].join(' ')
    spans.set(key,(spans.get(key)??0)+1)
  }
  const layers=m.order.map((layer,i)=>{
    const lines=m.segments.filter(t=>t.layer===layer)
    return {position:i+1,layer,thicknessMm:num(prop(m.physical[2*i],'thickness')),
      segments:lines.length,trackLengthMm:round(lines.reduce((s,t)=>s+distance(t.a,t.z),0)),
      viaBarrels:m.vias.filter(v=>v.layers.includes(layer)).length}
  })
  return {source:m.hash,footprints:m.footprints.length,segments:m.segments.length,arcs:m.arcs,
    vias:m.vias.length,spans:Object.fromEntries(spans),layers,zones:m.zones.length,decision:'HOLD'}
}
