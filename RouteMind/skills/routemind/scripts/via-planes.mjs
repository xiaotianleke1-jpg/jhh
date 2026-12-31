// A signal-only inner layer can legitimately omit the Copper block.
// Only the hole review accepts that form. Missing, truncated or mixed
// artwork must never be interpreted as an empty layer.
import {plotStream} from './cam-files.mjs'
import {sha} from './copper.mjs'
import {drawnTracks,matchTracks} from './terminal-plots.mjs'
import {copperRegions,padRegions} from './pour-region.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const body=l=>JSON.parse(l.slice(l.indexOf('||')+2).trim().replace(/\|$/,''))
function noFills(b,id){
 const index=b.rows.findLastIndex(l=>l.startsWith('{"type":"DOCHEAD"')&&body(l).docType==='PCB')
 check(index>=0,'缺少 PCB 文档')
 let count=0
 for(let i=index+1;i<b.rows.length;i++){
  const l=b.rows[i]
  if(l.startsWith('{"type":"DOCHEAD"'))break
  if(!/^\{"type":"(?:POUR|FILL)"/.test(l)||l.trim().endsWith('|||'))continue
  const v=body(l)
  if(l.startsWith('{"type":"POUR"'))count++
  check(Number.isInteger(v.layerId)&&v.layerId!==id,'工程中存在光绘未体现的铜区')
 }
 check(count===(b.inventory.POUR??0),'铺铜轮廓数不符')
}
function bareSignal(s,id,text){
 const {b,origin}=s
 check(Number.isInteger(id)&&id>14&&b.layers.get(id)==='SIGNAL'&&b.layerUse.get(id)===true&&
  !b.arcs.some(t=>t.layer===id),'无铺铜检查仅支持已启用的直线信号内层')
 noFills(b,id)
 const stream=plotStream(text).commands
 const rows=stream.split('\n').filter(Boolean)
 const blocks=['Pad','Via','Track']
 const unique=(t,after)=>rows.indexOf(t)>after&&rows.indexOf(t)===rows.lastIndexOf(t)
 const count=rows.indexOf('G04 Copper Areas: 0*')
 check(rows[0]==='G04 Layer: InnerLayer'+(id-14)+'*'&&count>0&&
  rows.filter(t=>t.startsWith('G04 Copper ')).length===1&&
  unique('G04 Scale: 100 percent, Rotated: No, Reflected: No*',0)&&
  rows.slice(0,count).every(t=>t.startsWith('G04 ')&&!/ (?:Start|End)\*$/.test(t))&&
  rows.slice(count+1,count+4).join(' ')==='%FSLAX45Y45*% %MOMM*% G75*','无铺铜的信号层光绘头不完整')
 let i=count+4
 for(const name of blocks){
  const end='G04 '+name+' End*'
  check(rows[i]==='G04 '+name+' Start*'&&unique(end,i+1),'无铺铜的信号层分段不完整')
  const j=rows.indexOf(end)
  for(let k=i+1;k<j;k++)check(/^(?:G0[123]X|G3[67]\*|SELECT )/.test(rows[k]),'无铺铜的信号层夹杂其他操作')
  i=j+1
 }
 check(i===rows.length-1&&rows[i]==='M02*','无铺铜的信号层存在未核对图形')
 padRegions(text,origin)
 const at=p=>p.map((x,k)=>x-origin[k])
 const expected=b.shapes.filter(t=>!t.via&&t.layer===id).map(t=>({a:at(t.a),b:at(t.b),width:t.r*2}))
 check(expected.length&&matchTracks([],drawnTracks(text),expected)===expected.length,'纯信号内层的走线曝光不符')
}
// The caller's verifiedCopperSnapshot has already checked the exact
// multiplicity and dimensions of via flashes on every layer.
export function viaRegions(s,id){
 const text=s.layers.get(id)
 check(text,'缺少铜层制版数据')
 if(text.includes('G04 Copper Start*'))return copperRegions(text,s.origin)
 bareSignal(s,id,text)
 return []
}
// EasyEDA may omit Track entirely on an inner plane. The converse is
// checked separately: a trace-bearing layer must still supply the block.
export function viaStatic(s,id){
 const text=s.layers.get(id),stream=plotStream(text).commands
 const part=name=>{
  const a=stream.split('G04 '+name+' Start*'),b=a[1]?.split('G04 '+name+' End*')
  check(a.length===2&&b?.length===2&&!a[0].includes('G04 '+name+' End*'),'走线或焊盘曝光区缺失')
  return sha(b[0])
 }
 const pad=part('Pad')
 if(stream.includes('G04 Track '))return [pad,part('Track')]
 const b=s.b
 check(b.layers.get(id)==='SIGNAL'&&b.layerUse.get(id)===true&&
  !b.shapes.some(t=>!t.via&&t.layer===id)&&!b.arcs.some(t=>t.layer===id)&&
  stream.startsWith('G04 Layer: InnerLayer'+(id-14)+'*\n')&&
  stream.split('\n').filter(t=>/^G04 .* (?:Start|End)\*$/.test(t)).join('|')===
    'G04 Copper Start*|G04 Copper End*|G04 Pad Start*|G04 Pad End*|G04 Via Start*|G04 Via End*'&&
  /G04 Via End\*\n+M02\*\s*$/.test(stream)&&
  /G04 Copper End\*\n+G04 Pad Start\*/.test(stream)&&
  /G04 Pad End\*\n+G04 Via Start\*/.test(stream)&&
  copperRegions(text,s.origin).length>0,'工程走线与无走线内层光绘不一致')
 return [pad,null]
}
export function fixedArtwork(s,id){
 const text=s.layers.get(id)
 const stream=plotStream(text).commands
 if(!stream.includes('G04 Copper Start*')){
  bareSignal(s,id,text)
  return 'signal-only'
 }
 const part=stream.split('G04 Copper End*')[1]?.split('G04 Pad Start*')[0]
 check(part,'缺少固定铜区制版图形')
 return 'filled'+part
}
