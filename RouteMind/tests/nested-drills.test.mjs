import test from 'node:test'
import {savedManifestMatches} from './nested-manifest.mjs'
import assert from 'node:assert/strict'
import {board,via,line} from '../examples/fixtures.mjs'
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {viaSerialRows,fieldLabels} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {containedMargin,circlePads,nestedTicket,chooseNested,nestedNets,nestedPage,outsideFlashes,pourDelta} from '../skills/routemind/scripts/nested-drills.mjs'

const hole={xy:[0,0],diameter:40,plated:true,slot:false}
const inner={...hole,xy:[12,5],diameter:8,r:8}
test('drill containment and annular copper containment are independent requirements',()=>{
 assert.deepEqual(containedMargin(hole,60,inner),{offset:13,drill:3,copper:9})
 for(const change of [{plated:false},{slot:true},{diameter:16},{xy:[16,0]},{xy:[15.97,0]},{r:18}])
  assert.throws(()=>containedMargin(hole,60,{...inner,...change}))
 for(const change of [{slot:true},{plated:false},{diameter:60}])
  assert.throws(()=>containedMargin({...hole,...change},60,inner))
})
const art=['G04 EasyEDA Pro v4.1.140, 2026-12-29 03:08:32*','G04 Scale: 100 percent, Rotated: No, Reflected: No*',
 '%FSLAX45Y45*%','%MOMM*%','%ADD10C,1.524*%','G75*','G04 Pad Start*','G54D10*','G01X2540Y-5080D03*',
 'G04 Pad End*','G04 Via Start*','G54D10*','G01X45Y67D03*','G04 Via End*',
 'G04 Copper Start*','G36*','G01X1Y2D02*','G01X3Y4D01*','G01X7Y8D01*','G01X1Y2D01*','G37*','G04 Copper End*','M02*'].join('\n')
test('pad witness requires an unscaled circular flash at a known position',()=>{
 assert.deepEqual(circlePads(art,[4,2]),[{xy:[5,0],diameter:60}])
 for(const malformed of [art.replace('100 percent','90 percent'),art.replace('G54D10*',''),art.replace('G54D10*','G54D10*\nG36*'),art.replace('G75*','%LPC*')])
  assert.throws(()=>circlePads(malformed,[0,0]))
 assert.equal(circlePads(art.replace('C,1.524','R,1.524X1.524'),[0,0])[0].diameter,null)
})
test('outside-via check detects even one altered plot instruction, including changed copper aperture',()=>{
 for(const t of [art.replace('X45Y67','X11Y11'),art.replace('03:08:32','12:00:00')])
  assert.deepEqual(outsideFlashes(art),outsideFlashes(t))
 for(const t of [art.replace('X3Y4','X3Y5'),art.replace('1.524','1.525'),art.replace('X2540','X2539')])
  assert.notDeepEqual(outsideFlashes(art),outsideFlashes(t))
 assert.throws(()=>outsideFlashes(art.replace('Via Start','Via Stop')))
})
test('repeated vertex diagnostics never authorize using changed artwork',()=>{
 const repeated=art.replace('G01X3Y4D01*','G01X3Y4D01*\nG01X3Y4D01*')
 assert.deepEqual(pourDelta(art,repeated),{before:0,after:0,repeats:[0,1]})
 assert.notDeepEqual(outsideFlashes(art),outsideFlashes(repeated))
 assert.deepEqual(pourDelta(art,art.replace('X3Y4','X3Y5')),{before:2,after:2,repeats:[0,0]})
})
const locked=(id,x)=>via(id,'GND',x,20,{locked:true})
const pad=(id,net='GND')=>JSON.stringify({type:'PAD_NET',id:JSON.stringify(['PAD_NET',id,'1','e1'])})+'||'+JSON.stringify({padNet:net})+'|'
const records=[locked('e9',2),pad('a'),locked('e10',10),locked('e11',22),pad('b'),line('k','SIG',0,0,40,0),locked('e20',90)]
const src=board(records),b=parseBoard(src)
function group(key,ids){
 const job={key,kind:'nested',net:'GND',pad:{label:key},changes:[],pairs:[],drop:ids.map(id=>({id,from:b.items.get(id).a,hole:4,width:8}))}
 return {...job,digest:sha(JSON.stringify(job))}
}
const plan={sha256:sha(src),sheets:'sheet',jobs:[group('ae1',['e10','e11']),group('be1',['e20'])],blocked:[]}
const req=nestedTicket(plan,['ae1'])
test('only selected complete locked via groups are omitted, preserving CRLF and every other record',()=>{
 const {candidate,jobs}=chooseNested(src,plan,req)
 assert.deepEqual(jobs,[plan.jobs[0]])
 assert.equal(candidate,board(records.filter((_,i)=>![2,3].includes(i))))
 assert.deepEqual(nestedNets(b,req,['SIG']),['SIG','GND'])
 assert.deepEqual(nestedNets(b,nestedTicket(plan,['ae1','be1'])),['GND'])
 assert.throws(()=>nestedNets(parseBoard(board([...records,pad('a')])),req))
 assert.throws(()=>nestedNets(b,req,Array.from({length:320},(_,i)=>String(i))))
})
test('requests cannot authorize a different design, pad, partial group or extra parameters',()=>{
 for(const keys of [[],['ae1','ae1'],['ce1']])assert.throws(()=>nestedTicket(plan,keys))
 for(const diff of [{sha256:'x'},{sheets:'old'},{items:[]},{items:[{key:'ae1',digest:'x'}]},{coords:[1,2]},
  {items:[...req.items,...req.items]},{confirmLocked:false},{reviewPads:1},{confirmFewerDrills:false},{copyOnly:false}])
  assert.throws(()=>chooseNested(src,plan,{...req,...diff}))
 assert.throws(()=>chooseNested(src+'\n',plan,req))
 const changed=structuredClone(plan);changed.jobs[0].drop.pop()
 assert.throws(()=>chooseNested(src,changed,req),/摘要/)
})
test('nested-drill preflight rejects missing acknowledgments, automatic modes and combined actions',()=>{
 for(const field of ['copyOnly','confirmFewerDrills','confirmLocked','reviewPads'])
  assert.throws(()=>runAgent('unused',{request:{...req,[field]:false},repour:true}),/焊盘内重叠孔/)
 for(const diff of [{repour:false},{trial:true},{draft:true},{constraints:{}},{spaceStitches:true},{routeBlank:true}])
  assert.throws(()=>runAgent('unused',{request:req,repour:true,...diff}),/焊盘内重叠孔/)
})
test('native display ids may already lag persistent ids, and both occurrence fields must shift exactly',()=>{
 const row=label=>({errorObjType:'Hole to Hole',objs:['e20','ae1'],obj1:{suffix:label},
  explanation:{errData:{obj1:'e20',obj1Type:'Hole',obj1Suffix:label,obj2:'ae1'}}})
 const original=row('(GND): e16'),labels=fieldLabels(b,[original],[]),drop=plan.jobs[0].drop
 const result=row('(GND): e14')
 assert.deepEqual(viaSerialRows([result],b,drop,labels),[original])
 assert.equal(result.obj1.suffix,'(GND): e14')
 for(const q of [row('(GND): e18'),row('(GND): e15'),{...result,obj1:original.obj1}])
  assert.throws(()=>viaSerialRows([q],b,drop,labels))
 assert.throws(()=>viaSerialRows([result],b,drop,new Map()))
})
test('review page embeds an inert payload and disables export by default',()=>{
 const html=nestedPage({...plan,blocked:[{reason:'</script><img src=x>'}]})
 assert.ok(!html.includes('<img src=x>')&&html.includes('id="save" disabled'))
 assert.ok(html.includes('jhh-nested-drills.json'))
})
test('allow offline serialization changes in the intermediate manifest only, preserving board and default sheet bindings',()=>{
 const a={default_sheet:'',config:'{"type":"META"}||{"defaultSheet":"page"}|',profile:{
  pcbs:{board:{uuid:'board',board:'b1',title:'PCB',zIndex:null,version:'1',updateTime:11}},
  schematics:{drawing:{uuid:'drawing',board:'b1',version:'1',updateTime:11}},owner:{uuid:'upstream',nickname:'example'}}}
 const c=structuredClone(a)
 c.config={defaultSheet:'page',settings:{}}
 c.default_sheet='page'
 c.profile.owner={uuid:'offline'}
 c.profile.pcbs.board.version='2'
 delete c.profile.pcbs.board.zIndex
 c.profile.simulations={}
 const check=t=>savedManifestMatches(JSON.stringify(a),JSON.stringify(t))
 assert.ok(check(c))
 for(const mutate of [t=>t.profile.pcbs.board.board='another',t=>t.default_sheet='changed',t=>t.config.settings.x=1,
  t=>delete t.profile.schematics.drawing,t=>t.profile.simulations.add=1,t=>t.profile.owner.other=true]){
  const q=structuredClone(c);mutate(q)
  assert.equal(check(q),false)
 }
})
