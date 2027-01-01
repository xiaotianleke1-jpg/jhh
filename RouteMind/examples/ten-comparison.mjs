// Offline comparison of native reads. Targets come from the independent
// sequential exercise. Rebuild layer use, spreads and errors from raw lengths.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {dualEvidence} from './ten-dual-metrics.mjs'

const published='18ff2e9631d2c6048876c12969114ed3ce6bd73c8cb217b9b70706f70659d38c'
const order=[1,15,16,17,18,19,20,21,22,2]
const sum=a=>a.reduce((x,y)=>x+y,0)
const round=x=>+x.toFixed(6)
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const digest=s=>assert.match(s,/^[a-f0-9]{64}$/)
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const targets=()=>dualEvidence().channels.flatMap(c=>c.groups.map(g=>g.targetMil))

function checkPlane(p,rows,plots){
 assert.equal(p.reference,21)
 assert.equal(p.physical,8)
 assert.deepEqual(p.routes,plots.filter(g=>g.added).map(({layer,physical,added})=>({
  layer,physical,nets:rows.filter(t=>t.layer===layer).length,tracks:added
 })))
 for(const q of [p.center,p.full]){
  assert.ok(Number.isInteger(q.affected)&&q.affected>0&&q.affected<=128&&Number.isInteger(q.interiorCount)&&q.interiorCount>=q.affected)
  assert.ok(q.largest.mil>0&&q.interiorMil>=q.largest.mil&&q.confirmedMil>0&&q.terminalMil>=0)
  assert.ok(rows.some(t=>'M_DATA_'+t.name===q.largest.net))
  assert.ok(Math.abs(q.confirmedMil+q.terminalMil+q.interiorMil-q.lengthMil)<=128*.000002+1e-9)
 }
 assert.equal(p.center.lengthMil,p.full.lengthMil)
 assert.ok(p.center.confirmedMil>=p.full.confirmedMil)
}

export function readMeasurement(record,mode,fixed=targets()){
 const {version,summary:v,groups,plane}=record
 assert.equal(version,1)
 assert.equal(v.status,'HOLD')
 assert.equal(v.mode,mode)
 assert.ok(['joint','margin','fine'].includes(mode))
 for(const k of ['hash','source','final'])digest(v[k])
 assert.deepEqual(v.ratlines,[128,0,0,0])
 assert.deepEqual(v.drc,[1319,1063,1063,1063])
 assert.deepEqual([v.files,v.pours,v.unchanged,v.vias,v.formatErrors],[25,111,32,6645,1384])
 assert.deepEqual(v.routed,{nets:128,tracks:mode==='joint'?6509:6489})
 assert.equal(v.tracks,24019+v.routed.tracks)
 assert.equal(v.spacing.gapMil,4.45)
 assert.equal(v.banks.length,2)
 assert.equal(groups.length,16)
 const rows=[],spread=[]
 for(const [i,g] of groups.entries()){
  const channel=i<8?'A':'B'
  assert.equal(g.group,channel+'/'+i%8)
  assert.equal(g.targetMil,fixed[i])
  for(const l of [g.lengths,g.segments,g.layers])assert.equal(l.length,8)
  for(const [j,n] of g.lengths.entries()){
   const id=i%8*8+j,layer=g.layers[j],tracks=g.segments[j],delta=round(n-g.targetMil)
   assert.equal(layer,channel==='A'||id===14||id===37&&mode!=='joint'?22:20)
   assert.ok(Number.isFinite(n)&&n>0&&Math.abs(delta)<=(mode==='fine'?.001:5))
   assert.ok(Number.isSafeInteger(tracks)&&tracks>0)
   rows.push({name:channel+id,group:g.group,target:g.targetMil,n,delta,layer,tracks})
  }
  spread.push(round(Math.max(...g.lengths)-Math.min(...g.lengths)))
 }
 const gaps=[v.spacing.gapMil]
 for(const [i,c] of v.banks.entries()){
  assert.equal(c.channel,i?'B':'A')
  digest(c.geometry)
  const nets=rows.slice(i*64,i*64+64)
  assert.equal(Math.max(...nets.map(t=>Math.abs(t.delta))),c.maxDeviationMil)
  assert.equal(Math.max(...spread.slice(i*8,i*8+8)),c.spreadMil)
  assert.equal(sum(nets.map(t=>t.tracks)),c.tracks)
  gaps.push(c.gaps.toExistingMil,c.gaps.betweenMil)
 }
 assert.equal(Math.min(...gaps),mode==='joint'?4:4.05)
 assert.equal(sum(rows.map(t=>t.tracks)),v.routed.tracks)
 assert.deepEqual(v.plots.map(t=>t.layer),order)
 for(const [i,p] of v.plots.entries()){
  assert.equal(p.physical,i+1)
  assert.equal(p.added,sum(rows.filter(t=>t.layer===p.layer).map(t=>t.tracks)))
  assert.ok(Number.isSafeInteger(p.tracks)&&p.tracks>=p.added)
 }
 assert.equal(sum(v.plots.map(p=>p.tracks)),v.tracks)
 checkPlane(plane,rows,v.plots)
 const max=rows.toSorted((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))[0]
 return {mode,rows,spread,max,gap:Math.min(...gaps),segments:v.routed.tracks,plane,
  unchangedLength:round(sum(rows.map(t=>t.n))-plane.full.lengthMil)}
}

export function validateComparison(v){
 assert.deepEqual([v.version,v.fixture,v.status,v.series.length],[1,'h610-10-layer-exercise','HOLD',3])
 const fixed=targets(),modes=['joint','margin','fine']
 const readings=v.series.map((entry,i)=>readMeasurement(entry,modes[i],fixed))
 const [first,second,last]=v.series.map(t=>t.summary)
 assert.ok(first.source===second.source&&second.source===last.source)
 assert.equal(new Set(v.series.map(t=>t.summary.hash)).size,3)
 // Original fanout and other tails are not included in the plane projection.
 for(const r of readings)assert.ok(Math.abs(r.unchangedLength-readings[0].unchangedLength)<.0003)
 const d=v.auto.decision
 assert.equal(v.auto.status,'HOLD')
 assert.equal(v.auto.mode,'preview')
 assert.equal(v.auto.hash,last.hash)
 assert.equal(v.auto.source,first.source)
 assert.equal(d.capacity,1+Math.floor(d.spanMil/d.pitchMil))
 assert.equal(d.demand,d.capacity+1)
 assert.equal(d.pitchMil,round(dualEvidence().channels[1].widthMil+d.minimumMil))
 const swaps=readings[0].rows.flatMap((t,i)=>{
  const r=readings[2].rows[i]
  assert.equal(readings[1].rows[i].layer,r.layer)
  return t.layer===r.layer?[]:[{net:'M_DATA_'+t.name,from:t.layer,layer:r.layer}]
 })
 assert.deepEqual(swaps,[{net:d.net,from:d.from,layer:d.layer}])
 assert.equal(hash(v),published,'发布的三组逐线原生记录不匹配')
 return readings
}
export function comparison(){
 const v=read(new URL('../evidence/ten-comparison.json',import.meta.url))
 return {series:validateComparison(v),decision:v.auto.decision}
}
export function compareReading(record){
 const {mode}=record.summary
 readMeasurement(record,mode)
 const v=read(new URL('../evidence/ten-comparison.json',import.meta.url))
 validateComparison(v)
 const baseline=v.series.find(t=>t.summary.mode===mode)
 // Folder exports can reissue document stamps and fill IDs. Compare the
 // recorded metrics only and say separately whether the bytes matched.
 const drop=({summary:{source,hash,final,...summary},...r})=>({summary,...r})
 assert.deepEqual(drop(record),drop(baseline),'独立试验的测量值有变化')
 return {mode,exact:['source','hash','final'].every(k=>record.summary[k]===baseline.summary[k])}
}
export function comparisonPage(){
 const template=readFileSync(new URL('./ten-comparison.html',import.meta.url),'utf8')
 return template.replace('{{DATA}}',()=>JSON.stringify(comparison()).replaceAll('<','\\u003c'))
}
export function main(args){
 const [mode,path]=args
 if(mode==='--check'&&args.length===1){
  const v=comparison()
  console.log('HOLD · 已复算三组各 128 条线长、十层用量和 L8 投影汇总。未调用 EDA。')
  return v.series.map(r=>[r.mode,r.gap,r.max.name,Math.abs(r.max.delta)])
 }
 if(args.length===2&&path&&!path.startsWith('--')){
  if(mode==='--compare'){
   const result=compareReading(read(path))
   return result.mode+' · 汇总与逐线读数相符。'+(result.exact?'板图指纹一致。':'板图指纹不同，仍需核实源码和采集记录。')
  }
  if(mode==='--html'&&/\.html$/i.test(path)){
   writeFileSync(path,comparisonPage(),{flag:'wx'})
   return '已生成离线复核页 '+path
  }
 }
 throw Error('用法  node examples/ten-comparison.mjs --check | --compare 本次采集.json | --html 新页面.html')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(main(process.argv.slice(2)))}catch(e){console.error(String(e.message).slice(0,310));process.exitCode=1}
}
