// Offline comparison of native reads. Targets come from the independent
// sequential exercise. Rebuild layer use, spreads and errors from raw lengths.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {dualEvidence} from './ten-dual-metrics.mjs'

const published='18ff2e9631d2c6048876c12969114ed3ce6bd73c8cb217b9b70706f70659d38c'
const widthHash='1d743160dff115b0e70778e28bf809be886e62130ca98d5d86b979290fec892f'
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
 assert.ok(['joint','margin','fine','width'].includes(mode))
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
   assert.ok(Number.isFinite(n)&&n>0&&Math.abs(delta)<=(['fine','width'].includes(mode)?.001:5))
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

// Preserve the three original captures as a separate published
// dataset. The fourth is an independently reopened, equal-length run.
export function validateWidth(record,v=read(new URL('../evidence/ten-comparison.json',import.meta.url))){
 const original=validateComparison(v)[2]
 const now=readMeasurement(record,'width')
 const {optimization:o,plane,summary:s}=record,prior=v.series[2]
 assert.equal(s.spacing.gapMil,prior.summary.spacing.gapMil)
 assert.equal(s.source,prior.summary.source)
 assert.notEqual(s.hash,prior.summary.hash)
 assert.notEqual(s.final,prior.summary.final)
 for(const t of ['center','full'])assert.deepEqual(o.before[t],prior.plane[t])
 assert.deepEqual(s.plots,prior.summary.plots)
 assert.equal(o.routes.length,128)
 let peak=0
 for(const [i,t] of o.routes.entries()){
  assert.equal(t.net,'M_DATA_'+now.rows[i].name)
  const a=original.rows[i],b=now.rows[i]
  assert.ok(a.layer===b.layer&&a.tracks===b.tracks&&a.target===b.target&&Math.abs(a.n-b.n)<.00000101)
  assert.ok(Number.isInteger(t.slides)&&t.slides>=0&&t.slides<=8)
  for(const key of ['center','full']){
   const [old,current]=t[key]
   assert.equal(t[key].length,2)
   assert.ok(Number.isFinite(old)&&old>=0&&Number.isFinite(current)&&current>=0&&current<=old+.000001)
   if(!t.slides)assert.equal(old,current)
  }
  assert.equal(t.spans.length,2)
  for(const [side,gaps] of t.spans.entries()){
   assert.ok(gaps.every(n=>Number.isFinite(n)&&n>0&&round(n)===n))
   // Every span and the unrounded total are rounded independently to 6 decimals.
   assert.ok(Math.abs(sum(gaps)-t.full[side])<=(gaps.length+1)*.0000005+1e-9)
  }
  const [left,right]=t.spans
  assert.ok(right.length<=left.length&&Math.max(0,...right)<=Math.max(0,...left)+.000001)
  if(!t.slides)assert.deepEqual(left,right)
  if(t.slides)assert.ok(t.full[0]-t.full[1]>.05||t.center[0]-t.center[1]>.05)
  if(t.full[0]-t.full[1]>o.routes[peak].full[0]-o.routes[peak].full[1])peak=i
 }
 assert.equal(o.routes.filter(t=>t.slides>0).length,o.changed)
 assert.equal(sum(o.routes.map(t=>t.slides)),o.slides)
 for(const key of ['center','full']){
  const left=o.before[key],right=plane[key]
  for(const [i,q] of [left,right].entries()){
   assert.ok(Math.abs(round(sum(o.routes.map(t=>t[key][i])))-q.interiorMil)<1e-7)
   assert.equal(o.routes.filter(t=>t[key][i]>0).length,q.affected)
   if(key==='full'){
    const spans=o.routes.flatMap(t=>t.spans[i].map(mil=>({net:t.net,mil})))
    assert.equal(spans.length,q.interiorCount)
    assert.deepEqual(spans.sort((a,b)=>b.mil-a.mil||a.net.localeCompare(b.net,'en',{numeric:true}))[0],q.largest)
   }
  }
  assert.equal(left.lengthMil,right.lengthMil)
  assert.ok(right.interiorMil<left.interiorMil&&right.terminalMil<=left.terminalMil&&
   right.interiorCount<=left.interiorCount&&right.largest.mil<=left.largest.mil)
 }
 assert.deepEqual([o.changed,o.slides],[112,541])
 assert.equal(o.terminals.length,3)
 assert.ok(o.terminals.every(t=>t.from>t.to&&t.to>0&&t.end==='start'&&['center','full'].includes(t.measure)))
 assert.deepEqual([...new Set(o.terminals.map(t=>t.net))].sort(),['M_DATA_B57','M_DATA_B59'])
 assert.equal(hash(record),widthHash,'已发布的第四组全线宽记录不一致')
 return {...now,optimization:o,peak}
}
export function widthEvidence(){
 return read(new URL('../evidence/ten-width.json',import.meta.url))
}
export function compareWidth(record){
 const wanted=widthEvidence()
 validateWidth(wanted)
 const {source,hash,final}=record.summary
 for(const t of [source,hash,final])digest(t)
 const exact=['source','hash','final'].every(k=>record.summary[k]===wanted.summary[k])
 const normalized=structuredClone(record)
 for(const k of ['source','hash','final'])normalized.summary[k]=wanted.summary[k]
 validateWidth(normalized)
 return {mode:'width',exact}
}

export function comparison(){
 const v=read(new URL('../evidence/ten-comparison.json',import.meta.url))
 return {series:[...validateComparison(v),validateWidth(widthEvidence(),v)],decision:v.auto.decision}
}
export function compareReading(record){
 const {mode}=record.summary
 if(mode==='width')return compareWidth(record)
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
// The spreadsheet contains only verified network IDs, measurements and
// fixed labels. Keep it usable without a host session or a web server.
export function reviewCsv(series=comparison().series){
 const {rows,optimization:o}=series[3]
 const fields=['网络','物理层','目标长度 mil','读回长度 mil','平移次数','精调待查 mil','优化待查 mil',
  '缩短 mil','精调区间数','优化区间数','精调最长 mil','优化最长 mil','结论']
 const entries=rows.map((t,i)=>{
  const r=o.routes[i]
  assert.match(r.net,/^M_DATA_[AB](?:[0-9]|[1-5][0-9]|6[0-3])$/)
  assert.equal(r.net,'M_DATA_'+t.name)
  const [before,after]=r.full,[a,b]=r.spans
  return [r.net,t.layer===20?'L7':'L9',t.target,t.n,r.slides,before,after,round(before-after),
   a.length,b.length,Math.max(0,...a),Math.max(0,...b),'HOLD']
 })
 entries.sort((a,b)=>b[11]-a[11]||b[6]-a[6])
 return '\ufeff'+[fields,...entries].map(row=>row.join(',')+'\r\n').join('')
}
export function comparisonPage(){
 const template=readFileSync(new URL('./ten-comparison.html',import.meta.url),'utf8')
 const data=comparison()
 return template.replace('{{DATA}}',()=>JSON.stringify({...data,csv:reviewCsv(data.series)}).replaceAll('<','\\u003c'))
}
export function main(args){
 const [mode,path]=args
 if(mode==='--check'&&args.length===1){
  const v=comparison()
  console.log('HOLD · 已复算四组各 128 条线长、十层用量、L8 投影及逐线变化。未调用 EDA。')
  return v.series.map(r=>[r.mode,r.gap,r.max.name,Math.abs(r.max.delta)])
 }
 if(args.length===2&&path&&!path.startsWith('--')){
  if(mode==='--compare'){
   const result=compareReading(read(path))
   return result.mode+' · 汇总与逐线读数相符。'+(result.exact?'板图指纹一致。':'板图指纹不同，仍需核实源码和采集记录。')
  }
  if(mode==='--csv'&&/\.csv$/i.test(path)){
   writeFileSync(path,reviewCsv(),{flag:'wx'})
   return '已导出 128 条网络的复核表 '+path
  }
  if(mode==='--html'&&/\.html$/i.test(path)){
   writeFileSync(path,comparisonPage(),{flag:'wx'})
   return '已生成离线复核页 '+path
  }
 }
 throw Error('用法  node examples/ten-comparison.mjs --check | --compare 本次采集.json | --html 新页面.html | --csv 新表格.csv')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(main(process.argv.slice(2)))}catch(e){console.error(String(e.message).slice(0,310));process.exitCode=1}
}
