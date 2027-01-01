import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {create,render,route,pairs} from '../skills/routemind/scripts/ddr-ten.mjs'
import {capture,fault,audit} from '../skills/routemind/scripts/ddr-audit.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {project,inspectCopy,write,json} from '../skills/routemind/scripts/agent-host.mjs'

const stages=['default','placed','routed','fault']
const keys=['fmt','net','pads','drc','lines','lengths','bus','cam']
function specimen(plan,key){
 const board=render(plan,key==='placed'?'placed':'routed',key==='default'?'default':'bga')
 if(key==='fault')board.src=fault(board.src)
 return board
}
export function replay(root){
 const plan=route(),ids=new Set(),result={version:1,status:'HOLD',scope:'DDR3L_SIGNALS_ONLY',blank:sha(render(plan,'blank').src)}
 for(const k of stages){
  const dir=join(root,k+'-read'),f=project(dir)
  const expected=specimen(plan,k)
  assert.ok(f.src===expected.src,'板图不一致 '+k)
  assert.deepEqual(JSON.parse(f.meta),expected.manifest)
  const data=Object.fromEntries(keys.map(n=>[n,json(join(dir,'host-'+n+'.json'))]))
  ids.add(data.net.value.target.parentProjectUuid)
  result[k]=capture(f.src,data,k)
  f.unchanged()
 }
 assert.equal(ids.size,4)
 return result
}
export function trial(out){
 const plan=route(),root=create(out,plan)
 for(const k of stages){
  const dir=join(root,k+'-read'),{manifest,src}=specimen(plan,k)
  const {data,missing}=inspectCopy(dir,JSON.stringify(manifest),src,plan.routes.map(t=>t.net),undefined,true)
  assert.deepEqual(missing,{})
  for(const n of keys)write(join(dir,'host-'+n+'.json'),data[n])
  console.log('已采集 '+k)
 }
 const result=replay(root)
 write(join(root,'result.json'),result)
 return result
}
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
export function checked(plan=route(),report=JSON.parse(read('../evidence/ten-ddr.json'))){
 assert.equal(sha(JSON.stringify(report)),'b52f417dabe9723d6533367c7c6b7e7c2fc26084c6822114239244724b17a22a')
 for(const k of stages)assert.equal(report[k].board,sha(specimen(plan,k).src))
 assert.equal(report.blank,sha(render(plan,'blank').src))
 const a=audit(render(plan).src)
 for(const k of ['measures','matched','gaps'])assert.deepEqual(a[k],report.routed[k])
 return report
}
export function html(plan=route(),report=checked(plan)){
 return read('./ten-ddr.html').replace('{{DATA}}',()=>JSON.stringify({plan,report,pairs}))
}
export function kit(dest){
 const plan=route(),report=checked(plan),root=create(dest,plan)
 write(join(root,'index.html'),html(plan,report))
 write(join(root,'measurements.json'),report)
 write(join(root,'README.md'),read('../DDR-TEN.md'))
 const csv=['Signal,U1_AM3358_ZCZ,U2_MT41K256M16TW,Layer,Before_mm,After_mm,Vias']
 for(const t of plan.routes){
  const measured=report.routed.measures.find(m=>m.net===t.net)
  csv.push([t.net,t.u,t.m,t.physical,t.before.toFixed(6),measured.mm,2].join(','))
 }
 write(join(root,'signals.csv'),csv.join('\r\n')+'\r\n')
 write(join(root,'balls.csv'),['Ref,Pin,Net,Scope',...plan.devices.flatMap(d=>d.pads.map(p=>
  [d.ref,p.num,p.net,p.net?'signal':'unassigned'].join(',')))].join('\r\n')+'\r\n')
 return root
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,out,...extra]=process.argv.slice(2)
 assert.ok(!extra.length)
 if(mode==='--check'&&!out)console.log(checked().routed.matched)
 else if(mode==='--kit'&&out)console.log(kit(out))
 else if(mode==='--html'&&out?.endsWith('.html'))write(out,html())
 else if(mode==='--run'&&out)console.log(trial(out).routed.matched)
 else if(mode==='--replay'&&out)console.log(checked(route(),replay(out)).routed.matched)
 else throw Error('node examples/ten-ddr.mjs --check | --kit 新目录 | --html 新文件.html | --run 新目录 | --replay 采集目录')
}
