// Rename only complete, matched endpoint sets. Work from the original
// records throughout so chains and cycles cannot collapse two nets.
import {isDeepStrictEqual as eq} from 'node:util'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const key=JSON.stringify
const token=/\$[A-Za-z0-9_]+/g
const put=(m,k,v)=>{check(!m.has(k),'网络或选择器记录不唯一 '+k);m.set(k,v)}
export function aliasRecords(lines,aliases,locked=new Set()){
 const names=new Map(aliases),reverse=new Map(aliases.map(([a,b])=>[b,a]))
 check(names.size&&names.size===aliases.length&&reverse.size===names.size&&
  aliases.every(([a,b])=>a!==b&&/^\$[A-Za-z0-9_]+$/.test(a)&&/^\$\d+N\d+$/.test(b)),'需要一对一的自动网络名')
 const tracked=n=>names.has(n)||reverse.has(n)
 const rename=n=>names.get(n)??n
 const nets=new Map(),rules=new Map(),rows=lines.slice(),bridges=[],changed={},contacts=new Map()
 const count=kind=>{changed[kind]=(changed[kind]??0)+1}
 const update=(r,h,v)=>{
  const {l,i}=r
  const next=l.replace(token,rename),j=next.indexOf('||')
  check(l!==next&&eq(JSON.parse(next.slice(0,j)),h)&&eq(JSON.parse(next.slice(j+2,-1)),v),
   '名称出现在未确认字段或改名范围不符')
  rows[i]=next;count(h.type)
 }
 let board=false
 for(const [i,l] of lines.entries()){
  if(!l.trim())continue
  const j=l.indexOf('||')
  check(j>0,'记录分隔符不完整')
  const h=JSON.parse(l.slice(0,j))
  if(h.type==='DOCHEAD')board=JSON.parse(l.slice(j+2).trim().replace(/\|$/,'')).docType==='PCB'
  if(!board||!l.includes('$')||!l.match(token)?.some(tracked))continue
  check(l.endsWith('|'),'含相关网络的板图记录行尾不受支持')
  const body=l.slice(j+2,-1),v=body?JSON.parse(body):null,r={i,h,v,l,j,body}
  if(h.type==='NET'||h.type==='RULE_SELECTOR'){
   const id=JSON.parse(h.id),isNet=h.type==='NET',n=isNet?id[1]:id[1]?.[1]
   check(tracked(n)&&h.id===key(isNet?['NET',n]:['RULE_SELECTOR',['NET',n]])&&
    !body.match(token)?.some(tracked),'网络或规则选择器引用不明确')
   put(isNet?nets:rules,n,r);continue
  }
  check(v&&!v.locked&&!v.groupId&&!v.partitionId&&!locked.has(v.layerId),'引用网络的图元已锁定、被删除或属于分组')
  const next={...v}
  if(h.type==='PAD_NET'){
   const a=JSON.parse(h.id)
   check(a.length===4&&a[0]==='PAD_NET'&&a[1]&&a[2]&&a[3]&&names.has(v.padNet),'非编号焊盘或映射不清')
   next.padNet=rename(v.padNet)
   const pins=contacts.get(v.padNet)??[];pins.push([a[1],a[2],a[3]]);contacts.set(v.padNet,pins)
  }else{
   check(['LINE','VIA','FILL','POUR'].includes(h.type),'网络名出现在不支持的图元 '+h.type)
   if(h.type==='FILL'&&v.isBridgingCopper===true){
    check(v.netName===''&&Array.isArray(v.networkList)&&v.networkList.length===2&&
     v.networkList.every(t=>typeof t==='string'&&t&&(!tracked(t)||names.has(t)))&&v.networkList.some(n=>names.has(n)),
     '桥接铜允许网络不明确')
    next.networkList=v.networkList.map(rename)
    check(new Set(next.networkList).size===2,'桥接铜两侧网络合并')
    bridges.push({id:h.id,from:v.networkList,to:next.networkList})
   }else{
    check(names.has(v.netName)&&!v.networkList?.length,'未匹配的目标名称已被图元使用')
    next.netName=rename(v.netName)
   }
  }
  update(r,h,next)
 }
 // Some converted projects retain a deleted NET and its selector under
 // the destination name. Reuse that key only when no live NET occupies it.
 for(const [from,to] of aliases){
  const src=nets.get(from),dst=nets.get(to)
  check(src?.v&&!src.v.netType&&!src.v.differentialName&&!src.v.equalLengthGroupName&&
   !src.v.isPositiveNet&&contacts.has(from),'源网络不完整、未接焊盘或带有特殊约束 '+from)
  if(dst&&!names.has(to)){
   check(!dst.body&&!reverse.has(from)&&rules.get(to)?.v&&!rules.has(from),
    '目标网络有占用，或删除标记及规则不匹配 '+to)
   const v=rules.get(to).v
   check(eq(v,{ruleOrder:4,ruleKeyValue:{},copperValue:{},innerPlaneValue:{}}),'目标网络存在独立设计规则')
   rows[src.i]=src.l.slice(0,src.j)+'|||'
   rows[dst.i]=dst.l.slice(0,dst.j+2)+src.body+'|'
   count('restored')
  }else{
   check(!dst||dst.v&&names.has(to),'名称链指向缺失网络')
   update(src,{...src.h,id:key(['NET',to])},src.v)
   const rule=rules.get(from)
   check(!rules.has(to)||names.has(to),'目标选择器冲突')
   if(rule){
    check(rule.v,'规则选择器已删除')
    update(rule,{...rule.h,id:key(['RULE_SELECTOR',['NET',to]])},rule.v)
   }
  }
 }
 return {candidate:rows.join('\n'),changed,bridges,contacts}
}
