// Also embedded verbatim in the standalone page. Both inputs have the
// same byte groups and targets. Never compare raw hashes of whole
// boards or infer movement from a length or a segment count alone.
export function pathDifference(before,after){
 const rows=[],moved=[],opened=[],kept=[]
 if(before.chart.groups.length!==after.chart.groups.length)throw Error('内存组数不同')
 let common=0
 for(const [i,g] of after.chart.groups.entries()){
  const base=before.chart.groups[i]
  if(g.items.length!==base.items.length)throw Error('组内网络数量不同')
  if(g.group!==base.group||g.targetMil!==base.targetMil)throw Error('分组或推算目标不同')
  for(const [j,t] of g.items.entries()){
   const from=base.items[j],net=t.net
   if(from.net!==net)throw Error('内存网络不对应')
   const row={group:g.group,net,from,to:t,delta:+(t.lengthMil-from.lengthMil).toFixed(6)}
   rows.push(row)
   if(!from.retained&&!t.retained){
    common++
    if(!from.routeKey||!t.routeKey)throw Error('缺少路径对照信息')
    if(from.routeKey!==t.routeKey)moved.push(row)
    else if(row.delta||from.segments!==t.segments)throw Error('相同路径的长度或段数不符')
   }else if(from.retained!==t.retained){
    if(t.retained)kept.push(row)
    else opened.push(row)
   }
  }
 }
 moved.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))
 return {rows,moved,opened,kept,common,equal:moved.filter(r=>!r.delta)}
}

// Keep the command-line summary separate from the local viewer. Never
// serialize raw paths, coordinates or the internal route keys here.
export function describeDifference(a,b,describe){
 const {moved,opened,kept,rows,common,equal}=pathDifference(a,b)
 const names=items=>items.map(t=>t.net)
 return {status:'HOLD',from:describe(a),to:describe(b),sharedRoutes:common,sameVertices:common-moved.length,
  newlyRouted:names(opened),nowRetained:names(kept),retainedInBoth:names(rows.filter(t=>t.from.retained&&t.to.retained)),
  sameLengthDifferentVertices:names(equal),changed:moved.map(r=>({net:r.net,group:r.group,
   segments:[r.from.segments,r.to.segments],lengthMil:[r.from.lengthMil,r.to.lengthMil],deltaMil:r.delta}))}
}
