// Reproducible blank-board design, native checks and fault control.
// Only the generated default fixture can run through this native workflow.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import {createK10,design,render} from '../skills/routemind/scripts/kelvin-ten.mjs'
import {auditCopper,checkCapture} from '../skills/routemind/scripts/kelvin-check.mjs'
import {inspectCopy,write,json,project} from '../skills/routemind/scripts/agent-host.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs'

const stages=['placed','routed','negative']
const keys=['fmt','net','pads','drc','lines','lengths','bus','cam']
export function faultSource(src){
 let changes=0
 const rows=src.split('\n').map(row=>{
  if(!row.startsWith('{"type":"LINE"'))return row
  const [head,body]=row.split('||'),t=JSON.parse(body.slice(0,-1))
  if(t.endX-t.startX!==2000)return row
  if(t.netName==='K10_W16'){t.endX-=100;changes++}
  if(t.netName==='K04_W08'){t.width=2;changes++}
  return head+'||'+JSON.stringify(t)+'|'
 })
 assert.equal(changes,2)
 return rows.join('\n')
}
export function negativeProof(src,data){
 const b=parseBoard(src)
 const target=data.net.value.target
 assert.equal(target.uuid,b.uuid)
 assert.equal(data.lines.value.source,b.digest)
 const {rows,rats}=inspected(data.drc,target)
 assert.deepEqual(rats.map(t=>t.net),['K10_W16'])
 const physical=rows.filter(t=>t.errorType==='Physical Error')
 const open=rows.filter(t=>t.errorType==='Connection Error')
 assert.ok(open.length===2&&rows.length===3&&physical.length===1&&open.every(t=>t.net==='K10_W16'))
 const track=b.shapes.find(t=>t.net==='K04_W08'&&t.r===1)
 assert.equal(track.layer,17)
 assert.deepEqual(physical[0].objs,[track.id])
 assert.equal(physical[0].ruleName,'trackWidth')
 return {board:b.digest,broken:rats[0].net,thin:track.net,rule:physical[0].ruleName,errors:rows.length}
}
export function replay(paths){
 const ids=new Set(),plan=design()
 const reports=stages.map((stage,i)=>{
  const dir=paths[i],f=project(dir)
  const base=render(plan,i===0?'placed':'routed')
  assert.deepEqual(JSON.parse(f.meta),base.manifest)
  assert.ok(f.src===(i===2?faultSource(base.src):base.src),'采集板图与重新生成的方案不一致')
  const data=Object.fromEntries(keys.map(k=>[k,json(join(dir,'host-'+k+'.json'))]))
  const target=data.net.value.target
  ids.add(target.parentProjectUuid)
  for(const k of keys){
   assert.ok(data[k].ok)
   if(k!=='fmt')assert.deepEqual(data[k].value.target,target)
  }
  assert.ok(data.fmt.value.ok)
  const result=i===2?negativeProof(f.src,data):checkCapture(f.src,data,plan,i===0)
  f.unchanged()
  return result
 })
 assert.equal(ids.size,3)
 const [placed,routed,negative]=reports
 return {version:1,status:'HOLD',blank:sha(render(plan,'blank').src),placed,routed,negative}
}
function format(path){
 const v=JSON.parse(execFileSync('lceda-pro',['format','validate','--file',path],
  {encoding:'utf8',timeout:90000,windowsHide:true,maxBuffer:8*1024*1024}))
 assert.ok(v.ok&&v.value.ok&&v.value.summary.error===0,'嘉立创格式检查失败')
}
const folders=root=>stages.map(stage=>join(root,stage+'-read'))
export function nativeTrial(out){
 const root=createK10(out),plan=design()
 const paths=folders(root)
 for(const stage of ['blank','placed','routed'])format(join(root,stage,'pcb','JHH-K10.epcb2'))
 const negative=join(root,'negative-control.epcb2')
 const candidate=faultSource(render(plan).src)
 write(negative,candidate);format(negative)
 for(const [i,dst] of paths.entries()){
  const stage=i===0?'placed':'routed'
  const f=project(join(root,stage)),base=render(plan,stage)
  assert.ok(f.src===base.src);assert.deepEqual(JSON.parse(f.meta),base.manifest)
  console.log('嘉立创独立复核 · '+['布局板','完成板','故障对照板'][i])
  const {data,missing}=inspectCopy(dst,f.meta,i===2?candidate:f.src,plan.lanes.map(t=>t.net),undefined,true)
  assert.deepEqual(missing,{})
  for(const k of keys)write(join(dst,'host-'+k+'.json'),data[k])
  f.unchanged()
 }
 const result=replay(paths)
 write(join(root,'result.json'),result)
 return result
}
export function recheck(root){
 const result=replay(folders(root))
 assert.deepEqual(result,json(join(root,'result.json')))
 return result
}
export function checkPublished(record=json(new URL('../evidence/ten-kelvin.json',import.meta.url))){
 const plan=design(),{placed,routed,negative}=record
 assert.equal(record.blank,sha(render(plan,'blank').src))
 for(const stage of ['placed','routed']){
  const {src}=render(plan,stage),b=parseBoard(src)
  assert.equal(record[stage].board,b.digest)
  auditCopper(b,plan,stage==='placed')
 }
 assert.equal(negative.board,sha(faultSource(render(plan).src)))
 assert.deepEqual([placed.ratlines,placed.errors,routed.ratlines,routed.errors],[60,80,0,0])
 assert.deepEqual([routed.parts,routed.lines,routed.vias],[40,252,72])
 assert.equal(routed.artwork.layers.length,10)
 assert.equal(routed.artwork.layers.reduce((n,t)=>n+t.tracks,0),routed.lines)
 assert.equal(sha(JSON.stringify(record)),'b92f7dd46c1be90f8d71ea7ee317c7db2370a3aee7c617dc3504a7ffa9174fa0','已发布复核记录发生变化')
 return record
}
export function preview(){
 const template=readFileSync(new URL('./ten-kelvin.html',import.meta.url),'utf8')
 const dataset={plan:design(),record:checkPublished()}
 return template.replace('{{DATA}}',()=>JSON.stringify(dataset))
}
export function probeTable(){
 const {lanes}=design()
 const header='Net,Layer,Width_mil,Length_mm,I+,V+,I-,V-'
 const rows=lanes.map(t=>[t.net,t.physical,t.line.w,50.8,...t.ends.flatMap(e=>[e.ref+'.1',e.ref+'.2'])].join(','))
 return [header,...rows,''].join('\r\n')
}
export function kit(out){
 const report=checkPublished(),root=createK10(out)
 write(join(root,'index.html'),preview())
 write(join(root,'probes.csv'),probeTable())
 write(join(root,'measurements.json'),report)
 write(join(root,'README.md'),readFileSync(new URL('../KELVIN.md',import.meta.url),'utf8'))
 return root
}
export function main(args){
 if(args.length===1&&args[0]==='--check')return checkPublished()
 const [mode,out]=args
 if(args.length===2&&out&&!out.startsWith('--')){
  if(mode==='--run')return nativeTrial(out)
  if(mode==='--replay')return recheck(out)
  if(mode==='--design')return createK10(out)
  if(mode==='--html'){assert.match(out,/\.html$/i);write(out,preview());return out}
  if(mode==='--kit')return kit(out)
 }
 throw Error('node examples/ten-kelvin.mjs --design 新目录 | --run 新目录 | --replay 已复核目录 | --check | --html 新文件.html | --kit 新目录')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(main(process.argv.slice(2))))}catch(e){console.error(String(e.stack).slice(0,540));process.exitCode=1}
}
