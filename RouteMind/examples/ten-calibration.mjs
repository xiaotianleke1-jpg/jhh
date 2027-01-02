import assert from 'node:assert/strict'
import {join,resolve,dirname,relative,sep,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync,mkdirSync,realpathSync} from 'node:fs'
import {project,workspace,write} from '../skills/routemind/scripts/agent-host.mjs'
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs'
import {render} from '../skills/routemind/scripts/ddr-ten.mjs'
import {calibration,previous,ground} from '../skills/routemind/scripts/ddr-calibration.mjs'
import {checkBalls} from '../skills/routemind/scripts/ddr-balls.mjs'
import {checked as original,board,produce,summary} from './ten-return.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
export const make=()=>calibration(original())
const layout=plan=>parseBoard(render(plan).src)
export function checks(b){
 const result=checkBalls(b)
 assert.deepEqual(result.states,{matched:184,open:226,reserved:2,missing:3,nc:5})
 for(const [ref,net,source] of [['R1','DDR_VTP','U1.J3'],['R2','DRAM_ZQ','U2.L8']]){
  const pads=b.features.filter(t=>t.kind==='PAD')
  assert.deepEqual(pads.filter(t=>t.net===net).map(t=>t.label).sort(),[ref+'.1',source])
  assert.equal(pads.find(t=>t.label===ref+'.2')?.net,'GND')
 }
 return result
}
export function replay(dir,run=false){
 const p=make()
 if(run)produce(dir,p,true)
 const {f,clean,result}=board(dir,p,true)
 const balls=checks(f.b)
 const ddr=result.traces.filter(t=>!['DRAM_ZQ','DDR_VTP'].includes(t.net))
 assert.equal(ddr.length,49)
 for(const old of original().end.proof.measures){
  const now=result.proof.measures.find(t=>t.net===old.net)
  assert.ok(Math.abs(old.mil-now.mil)<.00001,old.net)
 }
 const proof={...result.proof,states:balls.states,unassigned:balls.unassigned,reference:summary(ddr)}
 return {clean,proof}
}
export function checked(proof=JSON.parse(read('../evidence/ten-calibration.json'))){
 assert.equal(sha(JSON.stringify(proof)),'5842fd6f32b298860e659f4c732df5bbfd2d332c8a342484801ec4594c89e4ce')
 const b=layout(make()),result=checks(b)
 assert.equal(proof.source,b.digest)
 assert.deepEqual(proof.states,result.states)
 return proof
}
export function groundProof(){
 const g=JSON.parse(read('../evidence/ten-ground.json'))
 assert.equal(sha(JSON.stringify(g)),'3661e7c4e7b26bb1d9fda2375dc937947fefb0a0bc828fcca9474680492ea25e')
 assert.equal(layout(ground(original())).digest,g.source)
 return g
}
export function view(proof=checked()){
 const before=checkBalls(layout(previous(original()))),after=checks(layout(make()))
 assert.equal(before.rows.find(t=>t.label==='U2.H1').state,'conflict')
 const fixed=checkBalls(layout(ground(original())))
 return read('ten-calibration.html').replace('{{DATA}}',()=>JSON.stringify({before,after,fixed,proof,control:groundProof()}))
}
function save(out,result){
 write(join(out,'balls.json'),result)
 const quote=t=>'"'+String(t??'').replaceAll('"','""')+'"'
 const rows=result.rows.map(t=>[t.label,t.name,t.kind,t.state,t.expected,
  /^[=+@\-\s]/.test(t.actual)?"'"+t.actual:t.actual,...t.xy].map(quote).join(','))
 write(join(out,'balls.csv'),['Pad,Function,Group,Status,Expected,Actual,X_mil,Y_mil',...rows,''].join('\r\n'))
}
export function audit(input,out){
 assert.ok(/\.eprj3$/i.test(input),'请选择 .eprj3 目录工程文件')
 const rel=relative(dirname(realpathSync(input)),realpathSync(dirname(resolve(out))))
 assert.ok(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel),'请将报告保存在工程以外')
 const f=project(input)
 const names=f.src.split('\n').filter(t=>t.startsWith('{"type":"META"')).map(t=>JSON.parse(t.split('||')[1].replace(/\|$/,'')).description)
 assert.ok(['AM3358 ZCZ','MT41K256M16TW'].every(s=>names.includes(s+' experimental lands')),'仅限 D10 系列指定封装')
 const result=checkBalls(f.b)
 f.unchanged()
 save(workspace(out),result)
 f.unchanged()
 return result.states
}
export function kit(dir,out){
 const {clean,proof}=replay(dir)
 const root=workspace(out),folder=join(root,'D10Q')
 mkdirSync(folder);mkdirSync(join(folder,'pcb'))
 write(join(folder,'jhh-D10Q.eprj3'),clean.manifest)
 write(join(folder,'pcb','JHH-D10Q.epcb2'),clean.src)
 const f=project(folder)
 assert.equal(f.b.digest,proof.b)
 save(root,checks(f.b))
 write(join(root,'index.html'),view(proof))
 write(join(root,'report.json'),proof)
 write(join(root,'README.md'),read('../DDR-CALIBRATION.md'))
 return proof.reference
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,a,b,...rest]=process.argv.slice(2)
 assert.ok(!rest.length)
 if(mode==='--check'&&!a){groundProof();console.log(checked().states)}
 else if(mode==='--ground'&&a&&!b){
  const p=ground(original())
  produce(a,p,true)
  const {result}=board(a,p,true)
  console.log(result.summary,result.proof.baseline)
 }
 else if(mode==='--audit'&&a&&b)console.log(audit(a,b))
 else if(mode==='--html'&&a?.endsWith('.html')&&!b)write(a,view())
 else if(mode==='--run'&&a&&!b)console.log(replay(a,true).proof.reference)
 else if(mode==='--kit'&&a&&b)console.log(kit(a,b))
 else throw Error('node examples/ten-calibration.mjs --check | --audit D10工程 新目录 | --html 新文件.html | --run 新目录 | --kit 采集目录 新目录')
}
