import assert from 'node:assert/strict'
import {render} from './ddr-ten.mjs'
import {tune} from './ddr-match.mjs'
// U1 includes only VDDS_DDR and digital VSS, not VSS_OSC or VSSA.
// U2 includes VDD/VDDQ and VSS/VSSQ. No implicit VREF connections.
// Historical D10P negative control only. H1 is VREFDQ; J2 is VSS.
// The current D10Q corrects both assignments and routes in ground().
export const banks=[
 {GND:'A18 F8 A1 L13 G12 H12 L12 M12 G11 J11 K11 L11 H10 J10 K10 L10 M10 G9 H9 J9 K9 M9 G8 H8 J8 M8 H7 J7 K7 M7 H6 J6 M6 V18 N11 N10 N7 V1',VDDS_DDR:'E5 F5 G5 H5 J5 K5 L5'},
 {GND:'B1 B3 D1 E1 E2 G1 H1 M1 P1 T1 A9 B9 D8 E8 F9 G8 G9 J8 M9 P9 T9',VDDS_DDR:'A1 B2 C1 D2 F1 H2 K2 N1 R1 A8 C9 D9 E9 G7 H9 K8 N9 R9'}
]
export function feeds(devices){
 const list=[]
 for(const [i,part] of devices.entries())for(const [net,pins] of Object.entries(banks[i])){
  for(const name of pins.split(' ')){
   const pad=part.pads.find(t=>t.num===name)
   assert.ok(pad&&!pad.net)
   const [x,y]=pad.at
   pad.net=net
   pad.via=[x+(i?1:-1),y+1]
   list.push({ref:part.ref,pin:name,at:pad.at,via:pad.via,net})
  }
 }
 return list
}
// Retain only EDA's four generated copper regions. Discard display
// preferences added by the editor, never reuse a cache on changed geometry.
export function completed(plan,raw,saved){
 const {manifest,src}=render(plan)
 assert.ok(['P','Q'].includes(plan.variant))
 assert.equal(raw,src)
 const titles=text=>text.split('\n').filter(t=>t.startsWith('{"type":"POUR"')).sort()
 assert.deepEqual(titles(src),titles(saved))
 const expected=titles(src).map(t=>JSON.parse(t.split('||')[0]).id).sort()
 const caches=saved.split(/\r?\n/).filter(t=>t.startsWith('{"type":"POURED"')).map(t=>t.endsWith('|')?t:t+'|')
 const ids=caches.map(t=>{
  const [h,v]=t.split('||'),head=JSON.parse(h),[kind,id]=JSON.parse(head.id)
  assert.equal(kind,'POURED')
  assert.ok(JSON.parse(v.slice(0,-1)).pourFill.length)
  assert.ok(head.ticket>manifest.ticket)
  return id
 })
 assert.equal(ids.length,4)
 assert.deepEqual(ids.sort(),expected)
 manifest.ticket=manifest.g_ticket=Math.max(...caches.map(t=>JSON.parse(t.split('||')[0]).ticket))
 return {manifest,src:src+caches.join('\n')+'\n'}
}
export function power(){
 const plan=tune(feeds)
 plan.planes={2:'GND',4:'GND',7:'VDDS_DDR',9:'GND'}
 function cap(owner,x,y,side,bulk=false){
  const ref='C'+(plan.devices.length-1),pitch=bulk?2.5:1.25
  const pads=['GND','VDDS_DDR'].map((net,i)=>{
   const dx=i?pitch:-pitch,at=[x+dx,y],via=[x+dx,y+side*(bulk?2.7:1.7)]
   plan.feeds.push({ref,pin:String(i+1),at,via,net})
   return {num:String(i+1),local:[dx,0],at,via,net}
  })
  const footprint=bulk?'0805':'0402',uf=bulk?10:.1
  const pins=plan.feeds.filter(t=>t.ref===owner)
  const distance=net=>Math.min(...pins.filter(t=>t.net===net).map(t=>Math.hypot(t.at[0]-x,t.at[1]-y)*.4))
  plan.devices.push({ref,model:uf+'uF '+footprint,center:[x,y],pads,uf,footprint,owner,
   toPower:distance('VDDS_DDR'),toGround:distance('GND'),size:bulk?[44,52]:[22,23]})
 }
 for(const y of [7.5,12,55.5,59.5])for(const x of [62,67.5,73,78.5,84])cap('U1',x,y,y<34?1:-1)
 for(const y of [17,59])for(const x of [14,20,28])cap('U2',x,y,y<34?-1:1)
 for(let n=0;n<6;n++)cap('U2',8,24+n*5,1)
 for(const y of [14,58]){
  cap('U1',101,y,y<34?-1:1,true)
  cap('U2',42,y<34?14:62,y<34?-1:1,true)
 }
 return plan
}
