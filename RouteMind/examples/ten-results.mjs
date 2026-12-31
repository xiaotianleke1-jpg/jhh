// Publish only aggregate measurements and scalar length offsets. This
// page never evaluates code or loads board files from the report directory.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {summary,replayMatrix} from './ten-board.mjs'
import {replayInner} from '../skills/routemind/scripts/inner-resume.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'

const keys=['matrix','memory','channel','median','guided']
const stack=[1,15,16,17,18,19,20,21,22,2]
const read=relative=>readFileSync(new URL(relative,import.meta.url),'utf8')
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const max=v=>Math.max(...v.map(Math.abs))
const sum=v=>v.reduce((a,b)=>a+b,0)
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<.0000011,'测量值不一致')
const stable=(a,b)=>assert.deepEqual(a,b)
const fingerprint=s=>assert.match(s,/^[a-f0-9]{64}$/)

export function trialRecord(type,v){
 const result=summary(type,v)
 if(type==='matrix')return result
 const lengths=innerLengths(v).groups.map(({group,targetMil,offsetMil,items},index)=>{
  assert.equal(group,'A/'+index)
  const deltas=items.map((t,k)=>{
   assert.equal(t.net,'M_DATA_A'+(index*8+k))
   assert.ok(!t.retained&&Math.abs(t.lengthMil-targetMil-t.deltaMil)<.000001)
   return t.deltaMil
  })
  return {group,targetMil,offsetMil,deltas}
 })
 return {...result,board:v.isolatedSha256,widthMil:v.widthMil,limitMil:v.toleranceMil,
  newVias:v.vias,risk:v.risk,lengths}
}

function validateMemory(v){
 const full=v.type!=='memory',count=full?64:32
 fingerprint(v.board)
 stable(v.ratlines,[count,0,0,0])
 stable(v.drc,[1064+2*count,1064,1064,1064])
 stable([v.layer,v.newVias,v.viaCount,v.unchanged,v.formatErrors,v.rebuilt,v.files,v.viaPads],
  [22,0,6646,160-count,1384,111,25,full?6:0])
 stable(v.plots.map(p=>p.layer).sort((a,b)=>a-b),stack.toSorted((a,b)=>a-b))
 assert.ok(v.plots.every(p=>Number.isSafeInteger(p.existing)&&p.existing>=0&&p.added===(p.layer===22?v.tracks:0)))
 assert.equal(sum(v.plots.map(p=>p.existing)),32427-(full?4094:2718))
 assert.ok(v.gaps.toExistingMil>=4&&v.gaps.betweenMil>=4&&v.widthMil===4.2&&v.limitMil===5)
 assert.equal(v.lengths.length,count/8)
 const spans=[]
 v.lengths.forEach((g,i)=>{
  assert.equal(g.group,'A/'+i)
  assert.ok(Number.isFinite(g.targetMil)&&g.targetMil>0&&Number.isFinite(g.offsetMil))
  assert.equal(g.deltas.length,8)
  assert.ok(g.deltas.every(n=>Number.isFinite(n)&&Math.abs(n)<=v.limitMil))
  spans.push(Math.max(...g.deltas)-Math.min(...g.deltas))
 })
 near(max(spans),v.spreadMil)
 near(max(v.lengths.flatMap(g=>g.deltas)),v.maxDeviationMil)
 stable(v.risk,{channel:true,reversedStrobe:true,locked:true})
}
function projection(p){
 assert.ok(p.changed>0&&p.changed<=64&&p.slides>=p.changed)
 for(const kind of ['center','full']){
  const a=p.before[kind],b=p.after[kind]
  for(const t of [a,b]){
   // Four independently rounded values for each of the 64 traces.
   assert.ok(Math.abs(t.lengthMil-t.confirmedMil-t.terminalMil-t.interiorMil)<=4*64*.0000005+1e-9)
   assert.ok(t.affected<=64&&t.interiorCount>=t.affected&&t.largest.mil>0&&t.largest.mil<=t.interiorMil)
   assert.match(t.largest.net,/^M_DATA_A(?:[0-9]|[1-5]\d|6[0-3])$/)
  }
  near(a.lengthMil,b.lengthMil)
  assert.ok(a.interiorMil>b.interiorMil&&a.interiorCount>=b.interiorCount&&
   a.affected>=b.affected&&a.terminalMil>=b.terminalMil&&a.largest.mil>=b.largest.mil)
 }
 for(const t of [p.before,p.after]){
  near(t.center.lengthMil,t.full.lengthMil)
  assert.ok(t.center.confirmedMil>=t.full.confirmedMil)
 }
}
function native(v){
 assert.equal(v.type,'ten-hdi')
 stable([v.status,v.opens,v.before.footprints,v.after.footprints],['HOLD',32,209,209])
 for(const name of ['reference','damaged','blind','tuned','reopened','saved']){
  const q=v.stages[name]
  stable([q.opens,q.violations,q.parity],name==='damaged'?[32,64,0]:[0,0,0])
 }
 stable(v.before.spans,v.after.spans)
 stable(v.after.spans,{'micro F.Cu In1.Cu':308,'through F.Cu B.Cu':758})
 stable([v.after.vias,v.before.vias,v.plots.drills],[1066,1066,1066])
 stable([v.before.layers.length,v.after.layers.length,v.plots.plots.length],[10,10,10])
 assert.equal(v.after.source,v.saved)
 assert.equal(v.affected.length,5)
 for(const [i,t] of v.after.layers.entries()){
  assert.equal(t.position,i+1)
  stable(v.plots.plots[i],{layer:t.layer,tracks:t.segments,viaPads:t.viaBarrels})
 }
 assert.equal(sum(v.after.layers.map(t=>t.segments)),v.plots.tracks)
 assert.equal(sum(v.after.layers.map(t=>t.viaBarrels)),v.plots.viaPads)
 const p=v.planar
 stable([p.rows.length,p.within,p.limitMm],[32,32,.025])
 near(max(p.rows.map(t=>t.initialDeltaMm)),p.maxInitialMm)
 near(max(p.rows.map(t=>t.deltaMm)),p.maxTunedMm)
 for(const t of p.rows){
  near(t.finalMm-t.targetMm,t.deltaMm)
  near(t.initialMm-t.targetMm,t.initialDeltaMm)
  assert.ok(Math.abs(t.deltaMm)<=p.limitMm&&v.affected.includes(t.layer))
 }
}
export function validateResults({jlc,hdi}){
 stable(Object.keys(jlc),keys)
 for(const key of keys){
  const v=jlc[key]
  assert.equal(v.type,key)
  assert.equal(v.status,'HOLD')
  fingerprint(v.source)
  fingerprint(v.hash)
  if(key!=='matrix')validateMemory(v)
 }
 const {matrix:m,channel:c,guided:g,median:b}=jlc
 stable(m.ratlines,[621,0])
 stable(m.drc,[695,0])
 stable([m.parts,m.nets,m.pads,m.pours],[295,74,719,6])
 stable(m.byLayer.map(t=>t.layer),stack)
 stable(m.byLayer.filter(t=>!t.tracks).map(t=>t.layer),[15,16,18,21])
 assert.equal(sum(m.byLayer.map(t=>t.tracks)),m.plots.tracks)
 assert.equal(m.plots.layers,10)
 assert.equal(m.plots.drills*10,m.plots.viaFlashes)
 stable(m.warnings,[['ATTRMATCHCODE',1],['CHECKFLOATPIN',24]])
 stable(g.lengths,c.lengths)
 stable(g.plots,c.plots)
 assert.ok(g.gaps.toExistingMil>=c.gaps.toExistingMil&&g.gaps.betweenMil>=c.gaps.betweenMil)
 for(const v of [jlc.memory,b])v.lengths.forEach((t,k)=>near(t.targetMil-t.offsetMil,c.lengths[k].targetMil))
 assert.ok(c.lengths.every(t=>t.offsetMil===0))
 projection(g.projection)
 native(hdi)
 // Fixed regression snapshots. Changing either requires a new audited capture.
 assert.equal(digest(jlc),'5ba4f1ddd2d7a4d18ece304e40bb3a035801a06392bdc7ea4d707bd65a5b49b1')
 assert.equal(digest(hdi),'47bda69ceb49fe6f8a1e9947ff9833f6d43b57b623b66584919c23fd981d2352')
 return {jlc,hdi}
}
export function tenEvidence(){
 const load=s=>JSON.parse(read('../evidence/ten-'+s+'.json'))
 return validateResults({jlc:load('jlc'),hdi:load('hdi')})
}
export function resultsPage(data=tenEvidence()){
 validateResults(data)
 return read('ten-results.html').replace('/*DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
}
export function compareMetrics(actual,sample){
 // The host can reissue pour identifiers and change timestamps on
 // independent runs. Never substitute the sample's hashes for real ones.
 const metrics=({source,hash,board,...rest})=>rest
 stable(metrics(actual),metrics(sample))
 return digest(actual)===digest(sample)
}
export function compareRecording(type,dir){
 assert.ok(keys.includes(type)&&dir,'需要模式和完整的 verified 目录')
 const record=type==='matrix'?replayMatrix(dir).check:replayInner(dir).report
 return compareMetrics(trialRecord(type,record),tenEvidence().jlc[type])
}
export function main(args){
 const [mode,path,dir]=args
 if(mode==='--check'&&args.length===1){
  tenEvidence()
  console.log('通过 5 组嘉立创实测摘要和 1 组原生十层 HDI 摘要核对。只核查记录，未启动 EDA。')
 }else if(mode==='--html'&&path&&args.length===2){
  writeFileSync(path,resultsPage(),{flag:'wx'})
  console.log('HOLD · '+resolve(path))
 }else if(mode==='--compare'&&args.length===3){
  const exact=compareRecording(path,dir)
  console.log('HOLD · 复算后的实测指标与发布记录一致。'+(exact?'工程指纹相同。':'工程指纹不同，请保留本次复算记录。'))
 }else throw Error('用法  node examples/ten-results.mjs --check | --html 新报告.html | --compare 模式 verified目录')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{main(process.argv.slice(2))}catch(e){console.error(String(e.message).slice(0,330));process.exitCode=1}
}
