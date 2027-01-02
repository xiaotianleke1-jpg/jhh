import assert from 'node:assert/strict'
import {power} from './ddr-power.mjs'
import {shifts} from './ddr-shift.mjs'
import {length,pos,render} from './ddr-ten.mjs'
import {sha} from './copper.mjs'

// Replay only the accepted bend translations. No board files or copper
// caches are inputs. Require the exact D10P-R layout before rerouting.
export function previous(report){
 const plan=power()
 plan.fineness=4
 for(const {net,i,j,delta} of report.log){
  const t=plan.routes.find(t=>t.net===net)
  const change=Array.from(shifts(t.points.map(pos))).find(v=>v.i===i&&v.j===j&&v.delta===delta)
  assert.ok(change,'无法还原等长移线 '+net)
  t.points=change.moved.map(([x,y])=>[x*.0254/.4,-y*.0254/.4])
 }
 assert.equal(sha(render(plan).src),report.end.proof.source)
 return plan
}
export function ground(report){
 const plan=previous(report)
 // The editor can coalesce consecutive 45-degree pieces during
 // reopen. Emit each straight run once so native IDs remain stable.
 for(const t of plan.routes){
  const before=length(t.points)
  t.points=t.points.filter(([x,y],i,p)=>{
   if(!i||i===p.length-1)return true
   const [a,b]=p[i-1],[c,d]=p[i+1]
   return Math.abs((x-a)*(d-y)-(y-b)*(c-x))>1e-9||(x-a)*(c-x)+(y-b)*(d-y)<=0
  })
  assert.ok(Math.abs(length(t.points)-before)<1e-8)
 }
 // Rev Q p.17 and Rev R p.18, figure 7. The legacy fixture
 // grounded VREFDQ instead of VSS. Do not reuse that assignment.
 const mem=plan.devices[1],h1=mem.pads.find(t=>t.num==='H1'),j2=mem.pads.find(t=>t.num==='J2')
 const feed=plan.feeds.find(t=>t.ref==='U2'&&t.pin==='H1')
 assert.ok(h1.net==='GND'&&!j2.net&&feed.net==='GND')
 Object.assign(h1,{net:'',via:null})
 Object.assign(j2,{net:'GND',via:[30,38]})
 Object.assign(feed,{pin:'J2',at:j2.at,via:j2.via})
 const ras=plan.routes.find(t=>t.name==='RASn')
 ras.points.splice(1,1,[29,37],[57,37])
 assert.ok(Math.abs(length(ras.points)+.8*Math.SQRT2-ras.mm)<1e-7)
 return plan
}
export function calibration(report){
 const plan=ground(report)
 plan.variant='Q'
 // Make room for the via at (68,34). The replacement adds sqrt(2)
 // steps. Take exactly half that amount off each vertical tuning leg.
 const dq=plan.routes.find(t=>t.name==='DQM1')
 assert.deepEqual(dq.points.slice(-3),[[71,35],[70,34],[66,34]])
 dq.points.splice(-3,3,[71,34],[70,33],[67,33],[66,34])
 for(const i of [6,7,8,9])dq.points[i][1]-=Math.SQRT1_2
 assert.ok(Math.abs(length(dq.points)+.8*Math.SQRT2-dq.mm)<1e-7)
 function terminate(ref,ohms,net,chip,ball,physical,points,first,second,ground){
  const pin=plan.devices.find(d=>d.ref===chip).pads.find(t=>t.num===ball)
  assert.ok(!pin.net&&!pin.via)
  const from=points[0],to=points.at(-1)
  pin.net=net;pin.via=from
  const center=first.map((v,i)=>(v+second[i])/2)
  const pads=[first,second].map((at,i)=>({num:String(i+1),local:at.map((v,k)=>v-center[k]),at,
   net:i?'GND':net,via:i?ground:to}))
  plan.devices.push({ref,ohms,model:ohms+' ohm 1% 0402',center,pads,size:first[0]===second[0]?[23,22]:[22,23]})
  plan.feeds.push({ref,pin:'2',at:second,via:ground,net:'GND'})
  plan.routes.push({name:net,net,physical,from,to,points,ends:[pin.at,first],
   mm:length(points)+length([pin.at,from])+length([first,to])})
 }
 terminate('R1',49.9,'DDR_VTP','U1','J3',8,[[68,34],[67,35],[61.5,35],[60.5,36]],
  [60.5,34],[58,34],[58,38])
 terminate('R2',240,'DRAM_ZQ','U2','L8',3,[[16,34],[12,34]],
  [12,32],[12,29.5],[12,27.5])
 return plan
}
