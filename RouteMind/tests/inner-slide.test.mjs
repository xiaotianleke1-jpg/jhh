import test from 'node:test'
import assert from 'node:assert/strict'
import {nearestBoxPoint,zoneImpact,slideChoices} from '../skills/routemind/scripts/inner-slide.mjs'
import {innerClearance,slideInnerTracks,zoneReview} from '../skills/routemind/scripts/inner-bank.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {total} from '../skills/routemind/scripts/bus-length.mjs'

const rectangle=[-1,-2,4,6]
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
test('segment and box distances include crossings, internal ends, circular vias and tangent lines',()=>{
 const near=(a,b=a)=>nearestBoxPoint(a,b,rectangle)
 assert.deepEqual(near([-10,-1],[10,-1]),{center:[1.5,-1],distance:0})
 assert.deepEqual(near([1,1]),{center:[1,1],distance:0})
 assert.equal(near([-5,2],[0,3]).distance,0)
 assert.equal(near([4,8],[4,-11]).distance,0)
 assert.equal(near([7,10]).distance,5)
 assert.equal(near([7,1]).distance,3)
 close(near([2,10],[8,4]).distance,Math.SQRT2)
})

test('the browser test agrees with all four continuous edge distances on arbitrary rectangles',()=>{
 let state=17091
 const draw=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32)*150-75
 for(let n=0;n<800;n++){
  const a=[draw(),draw()],b=n%7?[draw(),draw()]:a
  const x=draw(),y=draw(),X=x+Math.abs(draw())+.1,Y=y+Math.abs(draw())+.1
  const corners=[[x,y],[X,y],[X,Y],[x,Y]],box=[x,y,X,Y]
  const inside=([p,q])=>p>=x&&p<=X&&q>=y&&q<=Y
  const expected=inside(a)||inside(b)?0:Math.min(...corners.map((p,i)=>lineDistance(p,corners[(i+1)%4],a,b)))
  const {center,distance}=nearestBoxPoint(a,b,box)
  close(distance,expected)
  close(distance,nearestBoxPoint(b,a,box).distance)
  close(lineDistance(center,center,a,b),0)
  const [u,v]=center
  close(Math.hypot(Math.max(x-u,u-X,0),Math.max(y-v,v-Y,0)),distance)
 }
})

test('preview lists each affected net once per zone, keeps actual indices and includes hidden groups',()=>{
 const jobs=[
  {net:'A',path:[[-9,-6],[2,-6],[2,7],[12,7]]},
  {net:'B',path:[[-30,20],[10,20]]},
  {net:'C',path:[[-30,19.9999],[10,19.9999]]}
 ]
 const context=[[0,0,0,0,4,false,'D'],[0,1,2,2,3,false,'D'],[0,0,5,4,4,false],[0,0,1,1,3,true]]
 const zones=[rectangle,[20,20,33,30],[100,100,107,108]]
 const copy=structuredClone({jobs,context,zones})
 const [a,b,c]=zoneImpact(jobs,context,zones,4)
 assert.deepEqual(a.routed.map(t=>t.net),['A','C'])
 assert.deepEqual(a.routed[0].parts,[0,1,2])
 assert.deepEqual([a.routed[0].part,a.routed[0].gapMil],[1,-2])
 assert.deepEqual(a.retained.map(t=>t.net),['D'])
 assert.deepEqual(a.retained[0].parts,[0,1])
 assert.deepEqual(b.routed.map(t=>t.net),['B','C'])
 assert.deepEqual(c,{index:2,routed:[],retained:[]})
 assert.deepEqual({jobs,context,zones},copy)
})

const track=(net,path)=>({net,path,link:{net,at:path[0],pad:{center:path.at(-1)},path:[[path[0][0]-8,path[0][1]],path[0]]}})
const primary=track('A',[[0,0],[50,0],[190,140],[510,140]])
const adjacent=track('B',[[58,-47],[197,92],[420,92]])
const other=track('C',[[117,236],[175,236],[225,286],[442,286]])
const first=[59,28,99,52],second=[179,254,199,266]
const settings=jobs=>({targets:new Map(jobs.map(t=>[t.net,total(t)])),toleranceMil:5,layer:15,widthMil:4.2,edgeMil:12,padGapMil:4.15})
const environment=(zones,shapes=[])=>({box:[-60,-90,560,350],contacts:[],holes:[],anchors:[],
 db:{shapes,guards:zones.map(([left,low,right,high])=>({left,low,right,high,manual:true,vertices:true,track:true,layer:15}))}})
const attempt=(jobs,zones,scope=environment(zones))=>slideInnerTracks(jobs,zones,settings(jobs),scope)

test('local edit changes just two bends, keeps length and clears a 12 mil keepout and adjacent copper',()=>{
 const jobs=[primary,adjacent,other],copy=structuredClone(jobs)
 assert.throws(()=>innerClearance(jobs,15,settings(jobs),environment([first])),/避让区/)
 const result=attempt(jobs,[first])
 assert.ok(result)
 const [m,n,k]=result
 assert.deepEqual(m.path,[[0,0],[92,0],[232,140],[510,140]])
 assert.equal(total(m),total(primary))
 assert.equal(n,adjacent);assert.equal(k,other)
 assert.deepEqual(jobs,copy)
 assert.deepEqual(zoneImpact(result,[],[first],4.2)[0].routed,[])
 assert.deepEqual(zoneReview(result,jobs,[first],4.2).zones,[{net:'A',part:1,gapMil:12.749242}])
 const actual=innerClearance(result,15,settings(jobs),environment([first]))
 assert.equal(actual.betweenMil,4.992388)
 // Preserve every existing route when the requested keepout misses all of them.
 assert.deepEqual(attempt(jobs,[[400,180,420,190]]),jobs)
})

test('shifts can coexist, cannot cross a fixed obstacle and never leave partial edits behind',()=>{
 const jobs=[primary,adjacent,other],copy=structuredClone(jobs)
 const paired=attempt(jobs,[first,second])
 assert.ok(paired)
 assert.deepEqual(paired.map(total),jobs.map(total))
 assert.equal(paired[1],adjacent)
 assert.notDeepEqual(paired[0],primary)
 assert.notDeepEqual(paired[2],other)
 const blocked=environment([first],[{net:'locked',a:[120,28],b:[120,28],r:4,layer:15}])
 assert.equal(attempt(jobs,[first],blocked),undefined)
 const sealed=[-3,200,545,340]
 assert.equal(attempt(jobs,[first,sealed]),undefined)
 assert.equal(attempt(jobs,[[-5,-5,5,5]]),undefined)
 assert.deepEqual(copy,jobs)
})

test('local edits respect rotations, mirrored board coordinates and reversed endpoints',()=>{
 const spins=[(x,y)=>[x,y],(x,y)=>[y,-x],(x,y)=>[-x,-y],(x,y)=>[-y,x]]
 for(const rotate of spins)for(const sign of [1,-1])for(const reverse of [true,false]){
  const transform=([x,y])=>rotate(sign*x+.125,y+.25)
  const turn=path=>(reverse?path.toReversed():path).map(transform)
  const jobs=[primary,adjacent,other].map(t=>track(t.net,turn(t.path)))
  const [[x,y],[X,Y]]=turn([first.slice(0,2),first.slice(2)])
  const zones=[[Math.min(x,X),Math.min(y,Y),Math.max(x,X),Math.max(y,Y)]]
  const scope=environment(zones)
  scope.box=[-600,-600,600,600]
  const result=attempt(jobs,zones,scope)
  assert.ok(result)
  assert.deepEqual(result[0].path,turn([[0,0],[92,0],[232,140],[510,140]]))
  assert.deepEqual(result.slice(1),jobs.slice(1))
  close(total(result[0]),total(jobs[0]))
  assert.equal(zoneReview(result,jobs,zones,4.2).zones[0].gapMil,12.749242)
 }
})

test('a native keepout remains binding even when both local distance checks would pass',()=>{
 const scope=environment([first]),jobs=[primary,adjacent,other]
 scope.db.guards.push({layer:15,vertices:true,kind:'KEEP_OUT',track:true,left:119,low:27,right:121,high:29})
 assert.equal(attempt(jobs,[first],scope),undefined)
 assert.ok(attempt(jobs,[first]))
})

test('no shortcut for a turn reversal, whole straight line, a blocked end or incompatible areas',()=>{
 const get=(path,parts=[1],zones=[first])=>[...slideChoices(path,parts,zones,4.2)]
 assert.deepEqual(get([[0,0],[50,0],[190,140],[150,140]]),[])
 assert.deepEqual(get([[0,0],[510,0]]),[])
 assert.deepEqual(get(primary.path,[0,1,2,3]),[])
 assert.deepEqual(get(primary.path,[1],[first,[-20,-10,500,200]]),[])
 const diagonal=[[0,0],[80,80],[220,80],[300,160]]
 const choices=get(diagonal,[1],[[128,72,144,88]])
 assert.ok(choices.length>2)
 for(const {moved} of choices){
  assert.equal(moved[0],diagonal[0]);assert.equal(moved[3],diagonal[3])
  close(total(track('N',moved)),total(track('N',diagonal)))
  assert.equal(zoneImpact([{path:moved}],[],[[128,72,144,88]],4.2)[0].routed.length,0)
 }
})
