// Keep every present member of one byte in the obstacle map. A subset is
// identified by the native opens, never chosen by filtering out difficult nets.
import {channelGrid} from './bus-grid.mjs'
import {total} from './bus-length.mjs'

const ordered=(a,b)=>a.pad.center[1]-b.pad.center[1]||a.at[0]-b.at[0]||a.at[1]-b.at[1]
const round=n=>+n.toFixed(6)
const check=(ok,message)=>{if(!ok)throw Error(message)}

export function partialMembers(lane,names,lens,connected){
 const selected=new Set(names)
 check(lane.data.length===8&&new Set(lane.data).size===8&&names.length>0&&names.length<8&&
  selected.size===names.length&&names.every(n=>lane.data.includes(n)),'缺线必须属于同一个完整的八线组')
 const routed=lane.data.filter(n=>selected.has(n))
 const retained=lane.data.filter(n=>!selected.has(n)).map(net=>{
  const lengthMil=lens.get(net)
  check(connected(net)&&Number.isFinite(lengthMil)&&lengthMil>0,'无法核实同组保留走线 '+net)
  return {net,lengthMil:round(lengthMil)}
 })
 return {routed,retained}
}

export function partialSpread(partial,jobs){
 const lengths=new Map(jobs.map(t=>[t.net,t.lengthMil]))
 check(lengths.size===jobs.length&&jobs.length===partial.routed.length&&
  partial.routed.every(net=>lengths.has(net)),'试补网络与缺线清单不符')
 for(const t of partial.retained){
  check(!lengths.has(t.net),'保留网络与补线重复')
  lengths.set(t.net,t.lengthMil)
 }
 const values=[...lengths.values()]
 check(values.length===8&&values.every(n=>Number.isFinite(n)&&n>0),'缺少八线组的完整线长')
 return round(Math.max(...values)-Math.min(...values))
}

export function partialOrders(links){
 check(links.length>=1&&links.length<8&&new Set(links).size===links.length,'部分补线仅处理 1 至 7 条不同网络')
 const row=links.toSorted(ordered)
 const outer=[]
 for(let i=0,j=row.length-1;i<=j;i++,j--){
  outer.push(row[i])
  if(j!==i)outer.push(row[j])
 }
 const byVia=row.toSorted((a,b)=>a.at[0]-b.at[0]||a.at[1]-b.at[1])
 const orders=[row,row.toReversed(),outer,outer.toReversed(),byVia,byVia.toReversed()]
 return [...new Map(orders.map(order=>[order.map(t=>row.indexOf(t)).join(),order])).values()]
}

// Preserve the same physical grid as a full group. Try each direction
// before declaring a crowded aisle unsolved. Length tuning and the final
// continuous geometry check are shared with the full-group path.
export function* partialSeeds(plan,db,r){
 const {links,lane}=plan,grid=channelGrid(db,links,r)
 const orders=partialOrders(links)
 const pair=db.shapes.filter(t=>!t.via&&t.layer===r.layer&&lane.strobe.includes(t.net))
 // A direct path from the first escape can block the only outlet of
 // another via. Follow intact neighbours from the connector back first.
 // "pull" changes costs, never the hard mask around those neighbours.
 const neighbours=db.shapes.filter(t=>!t.via&&t.layer===r.layer&&lane.data.includes(t.net))
 const options=[{bias:1.03,bend:1.5,reverse:true,pull:neighbours,gain:.24},
  {bias:1.01,bend:1.5},{reverse:true,bias:1.01,bend:2.5},
  {bias:.83,bend:0},{bias:1.08,bend:1.7,reverse:true,pull:pair,gain:.18}]
 const seen=new Set()
 for(const option of options)for(const order of orders){
  const paths=[]
  for(const link of order){
   const t=grid.solve(link,paths,option)
   if(!t.path)break
   paths.push({...t,link})
  }
  const key=JSON.stringify(paths.map(t=>[t.net,t.path]))
  if(seen.has(key))continue
  seen.add(key)
  yield {paths,grid}
  if(paths.length!==links.length||links.length<2)continue
  const adjusted=paths.slice()
  for(let i=paths.length-1;i>=0;i--){
   const t=paths[i],others=adjusted.filter((_,j)=>i!==j)
   const v=grid.solve(t.link,others,{roomMil:45,repulsion:.15,bend:2,bias:1.02})
   if(v.path&&total({...v,link:t.link})<=r.targetMil)adjusted[i]={...v,link:t.link}
  }
  const second=JSON.stringify(adjusted.map(t=>[t.net,t.path]))
  if(!seen.has(second)){seen.add(second);yield {paths:adjusted,grid}}
 }
}
