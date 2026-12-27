import {test} from 'node:test'
import assert from 'node:assert/strict'
import {forwardBend,oldFillConflict} from '../skills/routemind/scripts/bus.mjs'
import {profiledPads} from '../skills/routemind/scripts/pad-profile.mjs'
import {tuneMap,memoryCheckpoint} from '../solver/memory.mjs'
import {partialLanes} from '../skills/routemind/scripts/lanes.mjs'

test('one request binds both the complete inferred bank list and the distinct interrupted nets',()=>{
 const bundle={sha256:'board',nets:['A','B'],banks:['A','B'].map(n=>({nets:[n],layer:15,targetMil:120,toleranceMil:3}))}
 const read=q=>tuneMap(q,'board','sch',['C'],bundle)
 const input={action:'memory-gaps',extensions:[['C',18]],zones:[],sha256:'board',schematicHash:'sch',bundle}
 const q=structuredClone(input)
 q.bundle.banks[1].targetMil=142
 q.bundle.banks[1].toleranceMil=6
 q.bundle.banks[0].avoid=[[1,2,3,4]]
 assert.equal(read(q).get('C'),18)
 for(const change of [t=>delete t.bundle,t=>t.bundle.banks.reverse(),t=>t.bundle.banks[0].layer=16,
  t=>t.bundle.banks[0].targetMil=0,t=>t.bundle.banks.pop(),t=>t.bundle.nets.pop(),t=>t.extensions.push(['A',2]),
  t=>t.bundle.banks[1].toleranceMil=142,t=>t.bundle.banks[1].skipLocks=true]){
  const bad=structuredClone(q);change(bad)
  assert.throws(()=>read(bad))
 }
 assert.throws(()=>tuneMap(q,'board','sch',['C']))
 assert.throws(()=>partialLanes({},null,{lanes:[{data:['A','B']}]},new Set(['A']),new Set(['B'])),/范围/)
})
test('a short forward chamfer may overlap in width, loops, returns and jumps between layers cannot',()=>{
 const line=(a,b)=>({net:'a',a,b,layer:15})
 const x=line([0,0],[10,0]),y=line([10,0],[11,1]),z=line([11,1],[21,1])
 assert.ok(forwardBend([x,y],z,x))
 for(const s of [line([15,1],[21,1]),line([11,1],[-2,1]),line([11,1],[0,0]),{...z,net:'b'},{...z,layer:16},{...z,via:true}])
  assert.equal(forwardBend([x,y],s,x),false)
 assert.equal(forwardBend([x,line([10,0],[9,1])],z,x),false)
 assert.equal(forwardBend([x,y,y,y,y],z,x),false)
})
test('a native macro must agree with the mounted pad, including origin and polarity',()=>{
 const vertices=[[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]]
 const guard={id:'p',layer:1,guard:true,a:[0,0],r:2,profile:{vertices,padding:.01}}
 const pad={id:'p',layer:1,kind:'POLYGON',actual:[0,0]}
 const plot=['%FSLAX45Y45*%','%MOMM*%',
  '%AMPolygonMacro5*4,1,4,-0.0254,-0.0254,0.0254,-0.0254,0.0254,0.0254,-0.0254,0.0254,-0.0254,-0.0254,0*%',
  '%ADD30PolygonMacro5*%','%LPD*%','G54D30*','G01X2540Y2540D03*','M02*'].join('\n')
 const testPad=(s,p=pad,org=[-1,-1])=>profiledPads([guard],[p],s,org)[0]
 const refined=testPad(plot)
 assert.equal(refined.profiled,true)
 assert.ok(refined.padding>.01&&refined.left< -1&&refined.high>1)
 for(const p of [{...pad,layer:2},{...pad,hole:1},{...pad,actual:[0,1]}])assert.equal(testPad(plot,p),guard)
 for(const alt of [plot.replace('LPD','LPC'),plot.replace('M02*','G01X2540Y2540D03*\nM02*'),
  plot.replaceAll('0.0254','0.01'),plot.replace('G01X2540','G01X3540')])assert.equal(testPad(alt),guard)
 assert.equal(testPad(plot,pad,[0,0]),guard)
})
test('only an exact old pour to added copper ID and type can wait for repour',()=>{
 const b={uuid:'pcb',rows:['{"type":"POURED","id":"p"}||{"pourFill":[{"id":"old"}]}|']}
 const stale=oldFillConflict(b,new Map([['new','Via']]))
 const errData={obj1:'old',obj2:'new',obj1Type:'Copper Region(Filled)',obj2Type:'Via'}
 const row={errorType:'Clearance Error',objs:['old','new'],explanation:{errData}}
 assert.ok(stale(row))
 for(const edit of [{obj1:'unknown'},{obj2:'other'},{obj1Type:'Pad'},{obj2Type:'Track'}])
  assert.ok(!stale({...row,explanation:{errData:{...errData,...edit}}}))
 assert.ok(!stale({...row,errorType:'Connection Error'}))
 assert.ok(!stale({...row,objs:['old','other']}))
 assert.throws(()=>memoryCheckpoint({c:{baseline:[],b}},{net:{value:{target:{uuid:'pcb'}}},drc:{ok:false}}))
})
