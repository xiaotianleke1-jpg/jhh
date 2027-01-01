import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdirSync,readFileSync} from 'node:fs'
import {project,inspectCopy,pourD10Copy,workspace,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {route,create,render} from '../skills/routemind/scripts/ddr-ten.mjs'
import {capture,fault} from '../skills/routemind/scripts/ddr-audit.mjs'
import {tune,lane} from '../skills/routemind/scripts/ddr-match.mjs'
import {completed,power} from '../skills/routemind/scripts/ddr-power.mjs'
import {nominal,verifyPower} from '../skills/routemind/scripts/ddr-reference.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
const names=['fmt','net','pads','drc','lines','lengths','bus','cam']
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8')
const dropRules=src=>src.split('\n').filter(t=>!t.startsWith('{"type":"RULE"')).join('\n')
export function sample(root,stage){
 const dir=join(root,stage+'-read'),f=project(dir)
 const data=Object.fromEntries(names.map(n=>[n,json(join(dir,'host-'+n+'.json'))]))
 assert.equal(data.lines.value.source,f.b.digest)
 f.unchanged()
 return {...f,data}
}
export function collect(root,stage,plan,meta,src){
 const dir=join(root,stage+'-read')
 const {data,missing}=inspectCopy(dir,meta,src,plan.routes.map(t=>t.net),undefined,true)
 assert.deepEqual(missing,{})
 for(const n of names)write(join(dir,'host-'+n+'.json'),data[n])
}
export function replay(bdir,pdir){
 const bp=tune(),p=power(),before=route()
 const control={},sessions=new Set()
 const save=data=>sessions.add(data.net.value.target.parentProjectUuid)
 for(const k of ['routed','default','fault']){
  const f=sample(bdir,k),sampleBoard=render(bp,'routed',k==='default'?'default':'bga')
  assert.ok(f.src===(k==='fault'?fault(sampleBoard.src):sampleBoard.src))
  assert.deepEqual(JSON.parse(f.meta),render(bp).manifest)
  control[k]=capture(f.src,f.data,k)
  save(f.data)
 }
 control.groups=nominal(bp,control.routed.measures)
 const fixed=t=>t.routes.filter(r=>lane(r.name)<0).map(r=>[r.net,r.physical,r.points])
 assert.deepEqual(fixed(bp),fixed(before))
 const unfilled=project(join(pdir,'routed')),saved=project(join(pdir,'poured'))
 const poured=json(join(pdir,'pour.json')).value
 assert.equal(poured.target.uuid,unfilled.b.uuid)
 assert.ok(poured.pours.outlines===4&&poured.pours.rebuilt===4&&poured.after.ratlines.length===0)
 sessions.add(poured.target.parentProjectUuid)
 const clean=completed(p,unfilled.src,saved.src)
 const original=sample(pdir,'routed'),reopen=sample(pdir,'clean'),standard=sample(pdir,'default')
 assert.ok(original.src===saved.src&&reopen.src===clean.src&&standard.src===dropRules(clean.src))
 assert.deepEqual(JSON.parse(reopen.meta),clean.manifest)
 for(const f of [original,reopen,standard])save(f.data)
 assert.equal(sessions.size,7)
 const result=verifyPower(p,clean.src,reopen.data,original.data,standard.data)
 result.initialRats=poured.before.ratlines.length
 unfilled.unchanged();saved.unchanged()
 return {report:{version:1,status:'HOLD',control,result},clean}
}
export function trial(out){
 const root=workspace(out),bp=tune(),p=power()
 const bdir=create(join(root,'signal'),bp),pdir=create(join(root,'supply'),p)
 const b=project(join(bdir,'routed'))
 for(const k of ['routed','default','fault']){
  const board=render(bp,'routed',k==='default'?'default':'bga')
  collect(bdir,k,bp,b.meta,k==='fault'?fault(board.src):board.src)
 }
 b.unchanged()
 const f=project(join(pdir,'routed'))
 const {raw,saved}=pourD10Copy(join(pdir,'poured'),f.meta,f.src)
 write(join(pdir,'pour.json'),raw)
 const g=project(join(pdir,'poured'))
 const clean=completed(p,f.src,saved)
 collect(pdir,'routed',p,g.meta,saved)
 collect(pdir,'clean',p,JSON.stringify(clean.manifest),clean.src)
 collect(pdir,'default',p,JSON.stringify(clean.manifest),dropRules(clean.src))
 g.unchanged();f.unchanged()
 const {report}=replay(bdir,pdir)
 write(join(root,'report.json'),report)
 return report
}
export function checked(report=JSON.parse(read('../evidence/ten-power.json'))){
 assert.equal(sha(JSON.stringify(report)),'102c55771be2881c881b50d42f34d8179ad54579c3650c1d887469caeb907ec5')
 const {control:c,result:r}=report
 assert.equal(sha(render(tune()).src),c.routed.board)
 assert.equal(sha(render(power()).src),r.source)
 assert.deepEqual(nominal(power(),r.measures),r.groups)
 return report
}
export function view(report=checked()){
 const plans=[route(),tune(),power()]
 return read('./ten-power.html').replace('{{DATA}}',()=>JSON.stringify({plans,report}))
}
function table(path,header,rows){
 write(path,[header,...rows.map(t=>t.join(',')),''].join('\r\n'))
}
export function kit(bdir,pdir,out){
 const {report,clean}=replay(bdir,pdir)
 const root=workspace(out),p=power(),bp=tune()
 for(const [name,board] of [['D10B',render(bp)],['D10P',clean]]){
  const dir=join(root,name)
  mkdirSync(dir);mkdirSync(join(dir,'pcb'))
  write(join(dir,'jhh-'+name+'.eprj3'),board.manifest)
  write(join(dir,'pcb','JHH-'+name+'.epcb2'),board.src)
 }
 write(join(root,'index.html'),view(report))
 write(join(root,'README.md'),read('../DDR-POWER.md'))
 write(join(root,'report.json'),report)
 const {result:r}=report
 table(join(root,'signals.csv'),'Net,U1,U2,Layer,Byte,Length_mil,Length_mm,Flags',
  p.routes.map(t=>{
   const v=r.measures.find(a=>a.net===t.net).mil
   return [t.net,t.u,t.m,t.physical,lane(t.name)<0?'':lane(t.name),v,(v*.0254).toFixed(6),r.gaps.filter(a=>a.net===t.net).length]
  }))
 table(join(root,'caps.csv'),'Ref,Owner,Nominal_uF,Package,Nearest_power_mm,Nearest_ground_mm',
  p.devices.filter(t=>t.uf).map(t=>[t.ref,t.owner,t.uf,t.footprint,t.toPower.toFixed(4),t.toGround.toFixed(4)]))
 table(join(root,'review.csv'),'Net,Layer,Reference,Start_mil,End_mil,Span_mil,MidX_mil,MidY_mil',
  r.gaps.slice().sort((a,b)=>b.spanMil-a.spanMil).map(g=>[g.net,g.layer,g.ref,g.startMil,g.endMil,g.spanMil,...g.at]))
 table(join(root,'balls.csv'),'Ref,Pin,Net,State',p.devices.flatMap(t=>t.pads.map(v=>[t.ref,v.num,v.net,v.net?'assigned':'open'])))
 return root
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,a,b,c,...other]=process.argv.slice(2)
 assert.ok(!other.length)
 if(mode==='--check'&&!a)console.log(checked().result.groups)
 else if(mode==='--run'&&a&&!b)console.log(trial(a).result.groups)
 else if(mode==='--html'&&a?.endsWith('.html')&&!b)write(a,view())
 else if(mode==='--replay'&&a&&b&&!c)console.log(replay(a,b).report.result.groups)
 else if(mode==='--kit'&&a&&b&&c)console.log(kit(a,b,c))
 else throw Error('node examples/ten-power.mjs --check | --html 新文件.html | --run 新目录 | --replay B目录 P目录 | --kit B目录 P目录 新目录')
}
