import test from 'node:test'
import assert from 'node:assert/strict'
import {board,via} from '../examples/fixtures.mjs'
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {nearStack,lockTicket,chooseLocked,plottedFills,lockedPage,verifyDrawing,partialShift} from '../skills/routemind/scripts/locked-options.mjs'
import {viaSerialRows,beforeRepour,chooseSpacing} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'

const hole=(id,x,changes={})=>via(id,'GND',x,0,{holeDiameter:8,viaDiameter:16,locked:true,ruleName:'',
 topSolderExpansion:null,bottomSolderExpansion:null,unusedInnerLayers:[],...changes})
const src=board([hole('e1',0),hole('e2',.08),hole('e3',80),hole('e4',98)])
const b=parseBoard(src),get=id=>b.items.get(id)
const at=(x,props={})=>parseBoard(board([hole('e5',x,props)])).items.get('e5')
const seal=p=>({...p,digest:sha(JSON.stringify(p))})
const stack=seal({kind:'stack',key:'stack/e1/e2',net:'GND',keep:{id:'e1',xy:[0,0]},
 changes:[],drop:[{id:'e2',from:[.08,0],hole:8}]})
const shift=seal({kind:'shift',key:'shift/e3/e4',net:'GND',changes:[{id:'e4',from:[98,0],to:[100,0]}],drop:[]})
const plan={sha256:sha(src),sheets:'sch',jobs:[shift,stack]}
const ticket=lockTicket(plan,[stack.key,shift.key])

test('stack eligibility is pairwise, with matching physical attributes and a single net',()=>{
 assert.equal(nearStack([get('e1'),get('e2')]),.08)
 assert.equal(nearStack([get('e1'),at(0)]),0)
 assert.throws(()=>nearStack([get('e1'),get('e2'),at(-.15)]))
 for(const bad of [{netName:'SIG'},{holeDiameter:7},{viaDiameter:17},{unusedInnerLayers:[15]},{locked:false},
  {groupId:'x'},{partitionId:'a'},{ruleName:'blind'},{topSolderExpansion:0}]){
  assert.throws(()=>nearStack([get('e1'),at(.1,bad)]))
 }
})
test('reviewed lock choices bind all edits, flags, order, sheet and source',()=>{
 const result=chooseLocked(src,plan,ticket)
 assert.equal(result.candidate,board([hole('e1',0),hole('e3',80),hole('e4',100)]))
 const single=lockTicket(plan,[stack.key])
 assert.equal(single.acceptPositionChanges,false)
 assert.equal(chooseLocked(src,plan,single).candidate,board([hole('e1',0),hole('e3',80),hole('e4',98)]))
 const move=lockTicket(plan,[shift.key])
 assert.equal(move.acceptStackRemoval,false)
 assert.equal(parseBoard(chooseLocked(src,plan,move).candidate).items.get('e4').value.locked,true)
 for(const d of [{reviewed:[]},{acceptStackRemoval:false},{acceptPositionChanges:false},{sheets:'stale'},
  {copyOnly:false},{to:[1,2]},{action:'space-stitches'},{reviewed:ticket.reviewed.toReversed()},
  {reviewed:[...ticket.reviewed,...ticket.reviewed]},{reviewed:[{key:stack.key,digest:'wrong'}]}])
  assert.throws(()=>chooseLocked(src,plan,{...ticket,...d}))
 const altered=structuredClone(plan);altered.jobs[0].changes[0].to[0]=101
 assert.throws(()=>chooseLocked(src,altered,ticket))
 assert.throws(()=>chooseLocked(src+'\n',plan,ticket))
 assert.throws(()=>chooseSpacing(src,{...plan,jobs:[shift]}),/锁定/)
 assert.throws(()=>chooseLocked(src,plan))
 for(const other of [{repour:false},{trial:true},{draft:true},{routeBlank:true},{spaceStitches:true},{constraints:{}}])
  assert.throws(()=>runAgent('unused',{repour:true,request:ticket,...other}),/锁定孔/)
})
test('perimeter solver can preserve an infeasible interior while clearing every incident edge',()=>{
 const ids=['e1','e2','e3','e4','e5']
 const boardData=parseBoard(board(ids.map((id,i)=>hole(id,i*17))))
 const all=ids.map(id=>boardData.items.get(id)),s={b:boardData}
 const g={net:'GND',ids,count:4},req={rule:{gap:11.8},findings:ids.slice(1).map((id,i)=>({ids:[ids[i],id]}))}
 const job=partialShift(s,req,g,[all[0],all[2],all[4]],all,()=>({layers:[1,2],extra:[]}),[])
 assert.deepEqual(job.changes.map(t=>t.id).sort(),['e1','e5'])
 assert.equal(job.remaining,2)
 assert.deepEqual(job.details.map(t=>t.after),[12,12])
 assert.equal(job.anchors.length,3)
 assert.throws(()=>partialShift(s,req,g,[all[2]],all,()=>({}),[]))
})
test('DRC display serials may shift exactly by deletions before either endpoint',()=>{
 const row={obj1:{suffix:'(GND): e1'},obj2:{suffix:'(GND): e3'},objs:['e1','e4'],
  explanation:{errData:{obj1:'e1',obj2:'e4',obj1Suffix:'(GND): e1',obj2Suffix:'(GND): e3',minDistance:.5}}}
 const [out]=viaSerialRows([row],b,stack.drop)
 assert.equal(out.obj2.suffix,'(GND): e4')
 assert.deepEqual(out.objs,row.objs)
 assert.equal(out.explanation.errData.minDistance,.5)
 assert.equal(row.obj2.suffix,'(GND): e3')
 for(const bad of ['(GND): e2','(SIG): e3','(GND): e4']){
  const copy=structuredClone(row);copy.obj2.suffix=bad;copy.explanation.errData.obj2Suffix=bad
  assert.throws(()=>viaSerialRows([copy],b,stack.drop))
 }
 const mismatch=structuredClone(row);mismatch.explanation.errData.obj1Suffix='(GND): e99'
 assert.throws(()=>viaSerialRows([mismatch],b,stack.drop))
})
test('a filled region incident to a drill is temporary only for a moved hole and known layers',()=>{
 const st=parseBoard(src)
 st.rows.push('{"type":"POURED"}||{"pourFill":[{"id":"c"}]}|')
 const d={obj1Type:'Copper Region(Filled)',obj2Type:'Hole',obj1:'c',obj2:'e4',obj2Suffix:'(GND): e4',
  layerIds:[1,12],minDistance:.3,clearance:.6,errorType:'Safe Spacing'}
 const run=(layers,props={})=>beforeRepour(st,{rats:[],rows:[{objs:['c','e4'],errorType:'Clearance Error',
  errorObjType:'Copper Region(Filled) to Hole',explanation:{errData:{...d,...props}}}]},[],shift.changes,layers)
 assert.equal(run(new Set([1])),1)
 assert.throws(()=>run())
 assert.throws(()=>run(new Set([2])))
 for(const bad of [{layerIds:[1,2]},{obj2Type:'Via'},{obj2:'e3'},{minDistance:.61}])assert.throws(()=>run(new Set([1]),bad))
})
const gerber=lines=>['%FSLAX45Y45*%','%MOMM*%',...lines,'M02*'].join('\n')
test('solid fill witness requires a closed dark region with one move followed by straight edges',()=>{
 const t=gerber(['G04 PolygonModel Start*','G36*','G01X0Y0D02*','G01X2540Y0D01*','G01X0Y2540D01*',
  'G01X0Y0D01*','G37*','G04 Pad Start*'])
 assert.deepEqual(plottedFills(t,[1,2]),[[[1,2],[2,2],[1,3],[1,2]]])
 for(const v of [t.replace('X0Y0D01','X1Y0D01'),t.replace('2540D01','2540D02'),t.replace('G36*','%LPC*%\nG36*'),t.replace('G37*','')])
  assert.deepEqual(plottedFills(v,[0,0]),[])
})
test('drill drawing drops the exact number of duplicate symbols and preserves all other tools',()=>{
 const obj=(xs,tool='C,0.3')=>({origin:[0,0],files:new Map([['Gerber_DrillDrawingLayer.GDD',
  gerber(['%ADD10'+tool+'*%','G04 Drill Drawing Start*','G54D10*',...xs.map(x=>'G01X'+x*2540+'Y0D03*'),'G04 Drill Drawing End*'])]])})
 const jobs=[{changes:[{from:[8,0],to:[9,0]}],drop:[{from:[0,0]}]}]
 const a=obj([0,0,8,20])
 assert.equal(verifyDrawing(a,obj([0,9,20]),jobs),2)
 for(const t of [obj([0,9,21]),obj([0,9,20,0]),obj([0,9,20],'C,0.4'),obj([9,20])])assert.throws(()=>verifyDrawing(a,t,jobs))
})
test('review HTML escapes payload and does not allow bulk approval',()=>{
 const page=lockedPage({...plan,blocked:[],name:'</script><script>'})
 assert.ok(!page.includes('</script><script>'))
 assert.ok(page.includes('id="save" disabled')&&!page.includes('全选'))
 new Function(page.split('<script>')[1].split('</script>')[0])
})
