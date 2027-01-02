import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {join,resolve,relative,isAbsolute,dirname,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import {sample,collect} from './ten-power.mjs'
import {inspectLayer} from '../skills/routemind/scripts/return-audit.mjs'
import {project,workspace,write,pourD10Copy,inspectCopy,json} from '../skills/routemind/scripts/agent-host.mjs'
import {readArchive} from '../skills/routemind/scripts/cam-files.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {render,create,pairs} from '../skills/routemind/scripts/ddr-ten.mjs'
import {completed,power} from '../skills/routemind/scripts/ddr-power.mjs'
import {design} from '../skills/routemind/scripts/ddr-shift.mjs'
import {verifyPower,adjacent,plotKey} from '../skills/routemind/scripts/ddr-reference.mjs'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const round=x=>+x.toFixed(6)
const artwork=f=>readArchive(f.data.cam,f.data.net.value.target)
const defaults=src=>src.split('\n').filter(t=>!t.startsWith('{"type":"RULE"')).join('\n')
export function summary(traces){
 const spans=traces.flatMap(t=>t.ranges.filter(r=>!r.terminal))
 const mm=key=>round(traces.reduce((sum,t)=>sum+t[key]*.0254,0))
 return {nets:traces.length,affected:traces.filter(t=>t.interiorMil>0).length,gaps:spans.length,
  interior:mm('interiorMil'),terminal:mm('terminalMil'),worst:round(Math.max(0,...spans.map(r=>r.spanMil))*.0254)}
}
export function board(dir,plan,full){
 const src=project(join(dir,'routed')),saved=project(join(dir,'poured'))
 const raw=json(join(dir,'pour.json')).value
 assert.equal(raw.target.uuid,src.b.uuid)
 assert.ok(raw.pours.outlines===4&&raw.pours.rebuilt===4&&!raw.after.ratlines.length)
 const clean=completed(plan,src.src,saved.src)
 const original=sample(dir,'routed')
 assert.ok(original.src===saved.src)
 const f=full?sample(dir,'clean'):original
 let proof
 if(full){
  const standard=sample(dir,'default')
  assert.ok(f.src===clean.src&&standard.src===defaults(clean.src))
  assert.deepEqual(JSON.parse(f.meta),clean.manifest)
  assert.equal(new Set([raw.target,...[f,original,standard].map(v=>v.data.net.value.target)].map(t=>t.parentProjectUuid)).size,4)
  const v=verifyPower(plan,clean.src,f.data,original.data,standard.data)
  const {source,b,errors,ratlines,baseline,groups,format,measures,keys}=v
  proof={source,b,errors,ratlines,baseline,groups,format,measures,keys}
 }
 const scans=Object.entries(adjacent).map(([layer,ref])=>inspectLayer(f.b,f.data,+layer,ref))
 assert.ok(scans.every(t=>!t.skipped.length&&!t.errors&&!t.ratlines&&t.net===plan.planes[t.ref]))
 const traces=scans.flatMap(r=>r.traces)
 assert.deepEqual(traces.map(t=>t.net).sort(),plan.routes.map(t=>t.net).sort())
 src.unchanged();saved.unchanged();f.unchanged()
 const contours=Object.fromEntries(scans.map(t=>[t.ref,t.contour]))
 return {f,clean,drills:scans[0].drills,contours,result:{summary:summary(traces),traces,proof}}
}
export function accept(base,mid,end){
 for(const v of [mid,end]){
  assert.equal(v.traces.length,49)
  assert.ok(v.summary.interior<base.summary.interior&&v.summary.gaps<=base.summary.gaps&&
   v.summary.worst<=base.summary.worst&&v.summary.terminal<=base.summary.terminal,'参考铜指标回退')
  for(const a of base.traces){
   const b=v.traces.find(t=>t.net===a.net)
   assert.ok(b&&b.layer===a.layer&&a.ref===b.ref&&b.width===a.width&&b.path.length===a.path.length)
   assert.deepEqual([a.path[0],a.path.at(-1)],[b.path[0],b.path.at(-1)])
   assert.ok(Math.abs(a.lengthMil-b.lengthMil)<.00001&&b.interiorMil<=a.interiorMil+.00001,a.net)
   if(pairs.flat().includes(a.net.slice(4)))assert.deepEqual(a.path,b.path)
  }
 }
 assert.ok(end.summary.interior<mid.summary.interior)
 for(const k of ['errors','ratlines'])assert.equal(end.proof[k],0)
 for(const k of ['clearance','size','errors'])assert.ok(end.proof.baseline[k]<=base.proof.baseline[k],'默认规则回退 '+k)
 for(const m of base.proof.measures)assert.ok(Math.abs(m.mil-end.proof.measures.find(t=>t.net===m.net).mil)<.00001)
}
export function produce(dir,plan,full){
 create(dir,plan)
 const f=project(join(dir,'routed'))
 const {raw,saved}=pourD10Copy(join(dir,'poured'),f.meta,f.src)
 write(join(dir,'pour.json'),raw)
 const g=project(join(dir,'poured'))
 collect(dir,'routed',plan,g.meta,saved)
 if(full){
  const {manifest,src}=completed(plan,f.src,saved)
  collect(dir,'clean',plan,JSON.stringify(manifest),src)
  collect(dir,'default',plan,JSON.stringify(manifest),defaults(src))
 }
 f.unchanged();g.unchanged()
}
export function compare(a,b,c,run=false){
 const initial=power(),fine={...initial,fineness:4}
 if(run){produce(a,initial,true);produce(b,fine,false)}
 const base=board(a,initial,true),mid=board(b,fine,false)
 const files=artwork(mid.f)
 const {candidate,log}=design(fine,files,mid.f.b)
 if(run)produce(c,candidate,true)
 const end=board(c,candidate,true)
 for(const n of new Set(Object.values(adjacent))){
  assert.equal(plotKey(files.get('Gerber_InnerLayer'+(n-1)+'.G'+(n-1))),end.result.proof.keys[n-1])
 }
 accept(base.result,mid.result,end.result)
 assert.deepEqual(mid.contours,end.contours)
 assert.deepEqual(base.drills,end.drills)
 const contours=[]
 for(const v of [base,mid,end]){
  v.result.layers={}
  for(const [n,path] of Object.entries(v.contours)){
   let index=contours.findIndex(p=>JSON.stringify(p)===JSON.stringify(path))
   if(index===-1)index=contours.push(path)-1
   v.result.layers[n]=index
  }
 }
 const report={status:'HOLD',base:base.result,mid:mid.result,end:end.result,log,contours,drills:base.drills}
 return {report,clean:end.clean}
}
export function checked(report=JSON.parse(read('../evidence/ten-return.json'))){
 assert.equal(sha(JSON.stringify(report)),'a03e3a93f0dc903df140a014d91c8c58f96fc0bd816ef33ab191228ae52baf50')
 for(const v of [report.base,report.mid,report.end])assert.deepEqual(v.summary,summary(v.traces))
 accept(report.base,report.mid,report.end)
 return report
}
export function view(report){
 return read('./ten-return.html').replace('{{DATA}}',()=>JSON.stringify(report).replaceAll('<','\\u003c'))
}
export function audit(input,layer,ref,out){
 assert.ok(/\.eprj3$/i.test(input),'请选择目录工程中的 .eprj3 文件')
 const f=project(input)
 const rel=relative(dirname(realpathSync(input)),realpathSync(dirname(resolve(out))))
 assert.ok(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel),'请输出到工程目录以外')
 const root=workspace(out)
 try{
  const {data}=inspectCopy(join(root,'copy'),f.meta,f.src,undefined,undefined,true,f.schematic)
  const scan=inspectLayer(f.b,data,layer,ref)
  const {contour,drills,...rest}=scan
  const report={status:'HOLD',end:{...rest,layers:{[ref]:0},summary:summary(scan.traces)},contours:[contour],drills}
  f.unchanged()
  write(join(root,'review.json'),report)
  write(join(root,'index.html'),view(report))
  return report.end.summary
 }finally{f.unchanged()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,a,b,c,d,...rest]=process.argv.slice(2)
 assert.ok(!rest.length)
 if(mode==='--audit'&&d)console.log(audit(a,+b,+c,d))
 else if(mode==='--check'&&!a)console.log(checked().end.summary)
 else if(mode==='--html'&&a?.endsWith('.html')&&!b)write(a,view(checked()))
 else if(mode==='--run'&&a&&!b){
  const root=workspace(a)
  const {report}=compare(...['base','fine','shift'].map(n=>join(root,n)),true)
  write(join(root,'report.json'),report)
  write(join(root,'index.html'),view(report))
  console.log(report.end.summary)
 }else throw Error('node examples/ten-return.mjs --check | --html 新文件.html | --audit 工程.eprj3 信号层 参考层 新目录 | --run 新目录')
}
