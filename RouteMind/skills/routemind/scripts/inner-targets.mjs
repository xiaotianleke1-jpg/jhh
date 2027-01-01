// Once an entire channel is open there are no longer four independent
// reference bytes. Accept only an explicit, board-bound length table.
import {isDeepStrictEqual as equal} from 'node:util'
import {checkCorridors} from './inner-directions.mjs'
const check=(ok,message)=>{if(!ok)throw Error(message)}
const round=n=>+n.toFixed(6)
export const groupName=lane=>lane.channel+'/'+lane.index
export function channelTable(table,source,groups){
 check(/^[0-9a-f]{64}$/.test(source)&&Array.isArray(groups)&&groups.length===8&&
   /^[A-Z]\/0$/.test(groups[0])&&groups.every((g,i)=>g===groups[0][0]+'/'+i),
   '全通道需同一通道的八个完整字节组')
 const entries=groups.map((group,i)=>{
  const targetMil=table?.entries?.[i]?.targetMil
  check(Number.isFinite(targetMil)&&targetMil>0&&targetMil<=100000&&round(targetMil)===targetMil,
   '缺少或无效的指定平面长度 '+group)
  return {group,targetMil}
 })
 const canonical={source,unit:'mil',basis:'specified-planar',entries}
 if(table?.precisionMil!==undefined){
  const p=table.precisionMil
  check(Number.isFinite(p)&&p>=.001&&p<5&&+p.toFixed(3)===p,
   '精调偏差须为 0.001 至小于 5 mil，最多三位小数')
  canonical.precisionMil=p
 }
 if(table?.referencePolicy!==undefined){
  check(table.referencePolicy==='full-width','只支持两面相邻的全线宽投影检查')
  canonical.referencePolicy=table.referencePolicy
 }
 if(table?.corridors!==undefined){
  checkCorridors(table.corridors)
  canonical.corridors=structuredClone(table.corridors)
 }
 check(equal(table,canonical),'指定平面长度表与当前板图、单位或组别不符')
 return canonical
}
export function specifiedTiming(lane,lens,table){
 const reference=lane.strobe.map(n=>lens.get(n))
 const targetMil=table.entries[lane.index].targetMil
 check(reference.length===2&&reference.every(n=>Number.isFinite(n)&&n>0)&&
  table.entries[lane.index].group===groupName(lane),'指定长度表缺少选通对或组别不符')
 const strobeMil=round((reference[0]+reference[1])/2)
 return {basis:'specified-planar',strobeMil,offsetMil:round(targetMil-strobeMil),targetMil,peers:[]}
}
