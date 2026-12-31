import test from 'node:test'
import assert from 'node:assert/strict'
import {fanoutWidths,innerTicket,checkInnerTicket,innerClearance,innerPage,pickInnerSegment,readInnerBox,innerDimension} from '../skills/routemind/scripts/inner-bank.mjs'
import {turnOrders,turnPartition,turnProfile,partialTurnSeeds,escapeRows,escapeSeeds} from '../skills/routemind/scripts/inner-turn.mjs'
import {throughObstacle,mountPath,innerGuard} from '../skills/routemind/scripts/inner-mounts.mjs'
import {padRegions} from '../skills/routemind/scripts/pour-region.mjs'
import {channelGrid} from '../skills/routemind/scripts/bus-grid.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'

const rule={layer:15,widthMil:4,stepMil:1,clearanceMil:4.05,padGapMil:4.15,marginMil:35,edgeMil:12,pitchMil:12}
const link=(net,at,to)=>({net,at,drill:{r:3},pad:{a:to,b:to,center:to,r:4},path:[at]})
const blank={shapes:[],features:[],guards:[],arcs:[]}
const line=(a,b,net)=>({a,b,net,layer:15,r:2})

const shaped=(dx=0,dy=0)=>{
 const shift=([x,y])=>[x+dx,y+dy]
 const track=(net,path)=>path.slice(1).map((b,i)=>({net,a:shift(path[i]),b:shift(b),r:2,layer:15}))
 const start=(net,x,y)=>{const at=shift([x,0]),b=shift([490,y]);return {net,at,drill:{r:4},pad:{a:b,b,center:b,r:4},path:[at]}}
 const db={features:[],guards:[],arcs:[],shapes:[
  ...track('P',[[100,5],[100,220],[180,300],[480,300]]),
  ...track('N',[[110,2],[110,218],[182,290],[480,290]]),
  ...track('D',[[130,0],[130,210],[190,270],[490,270]])]}
 const links=[start('W',40,358),start('X',155,244),start('Y',75,330)]
 const plan={links,lane:{data:['W','X','Y','D'],strobe:['P','N']}}
 const r={stepMil:1,layer:15,widthMil:4,targetMil:750,toleranceMil:5,pitchMil:12,marginMil:40,
 clearanceMil:4.05,padGapMil:4.15,edgeMil:12}
 return {db,plan,r,box:[...shift([0,-40]),...shift([530,398])]}
}
test('partial bends grow away from the strobe without moving retained traces or relying on net labels',()=>{
 const explore=({db,plan,r,box},[x,y])=>[...partialTurnSeeds(turnProfile(plan,db,r),plan,db,box,r)]
  .map(({paths})=>paths.map(t=>[t.net,t.path.map(([a,b])=>[a-x,b-y])]))
 const setup=shaped(),copy=structuredClone(setup)
 const choices=explore(setup,[0,0])
 assert.ok(choices.length>=2)
 assert.deepEqual(setup,copy)
 assert.deepEqual(choices[0].map(([name])=>name),['Y','W','X'])
 assert.deepEqual(choices[1].at(-1),choices[0].at(-1))
 assert.ok(choices.some(paths=>paths[0][0]==='X'))
 for(const choice of choices){
  assert.deepEqual(choice.map(([name])=>name).sort(),['W','X','Y'])
  for(const [name,path] of choice){
   const link=setup.plan.links.find(t=>t.net===name)
   assert.deepEqual(path[0],link.at)
   assert.deepEqual(path.at(-1),link.pad.center)
   for(const t of setup.db.shapes)for(let i=1;i<path.length;i++)
    assert.ok(lineDistance(path[i-1],path[i],t.a,t.b)>=8)
  }
 }
 const moved=shaped(125,-190)
 moved.plan.links.reverse()
 assert.deepEqual(explore(moved,[125,-190]),choices)
})
test('a one-sided opening, missing guide or human barrier cannot yield a split seed',()=>{
 const list=({db,plan,r,box})=>[...partialTurnSeeds(turnProfile(plan,db,r),plan,db,box,r)]
 const a=shaped(),b=shaped(),c=shaped(),d=shaped()
 a.plan.links.splice(1,1)
 b.db.shapes=b.db.shapes.filter(t=>t.net!=='D')
 c.db.guards.push({vertices:true,manual:true,kind:'KEEP_OUT',track:true,layer:15,left:250,right:255,low:-50,high:405})
 d.db.shapes=d.db.shapes.filter(t=>t.net!=='N')
 for(const setup of [a,b,c,d])assert.deepEqual(list(setup),[])
})

test('the launch column can put five escapes on one side even when the pad heights suggest four',()=>{
 const make=(dx,dy)=>{
  const shift=([x,y])=>[x+dx,y+dy]
  const pins=[[82,0,260],[51,0,310],[52,-35,340],[52,-17,370],[30,0,400],[150,0,240],[150,-60,170]]
  const links=pins.map(([x,y,v],i)=>link(String(i),shift([x,y]),shift([460,v])))
  const stem=line(shift([105,0]),shift([105,170]),'P')
  const pair=[stem,line(shift([195,280]),shift([460,280]),'P')]
  return {links,pair,stem}
 }
 const a=make(0,0),b=make(-45,315)
 b.links.reverse()
 const list=v=>escapeRows(v.links,{stem:v.stem},v.pair,12).map(waves=>waves.map(r=>r.map(t=>t.net)))
 const orders=list(a)
 assert.deepEqual(orders[0],[['0','2','1','3','4'],['5','6']])
 assert.deepEqual(orders,list(b))
 assert.deepEqual(escapeRows(a.links,undefined,a.pair,12)[0].map(w=>w.length),[3,4])
 assert.deepEqual(escapeRows(a.links,undefined,[],12),[])
 assert.deepEqual(escapeRows(a.links.slice(0,2),a,a.pair,12),[])
})
test('fallback guides are soft costs and never clear an intact net or an avoidance wall',()=>{
 const explore=({db,plan,r})=>[...escapeSeeds(turnProfile(plan,db,r),plan,db,r)].filter(t=>t.paths.length===plan.links.length)
 const scene=shaped(),before=structuredClone(scene)
 const solved=explore(scene)
 assert.ok(solved.length)
 for(const {paths} of solved)for(const t of paths){
  assert.notEqual(t.net,'D')
  for(let i=1;i<t.path.length;i++)for(const s of scene.db.shapes)
   assert.ok(lineDistance(t.path[i-1],t.path[i],s.a,s.b)>=8)
 }
 assert.deepEqual(scene,before)
 const blocked=shaped()
 blocked.db.guards.push({vertices:true,manual:true,kind:'KEEP_OUT',track:true,layer:15,left:250,right:255,low:-60,high:410})
 assert.deepEqual(explore(blocked),[])
 const none=shaped()
 none.db.shapes=none.db.shapes.filter(t=>t.net!=='D')
 assert.deepEqual(explore(none),[])
})

test('hit testing chooses finite segments, respects group filters and keeps stable endpoint ties',()=>{
 const paths=[{net:'P',path:[[1,1],[7,1],[10,4]]},{net:'N',path:[[1,3],[6,3]]}]
 assert.deepEqual(pickInnerSegment(paths,[8,2],1),{index:0,part:1,distance:0})
 assert.deepEqual(pickInnerSegment(paths,[7,1],1),{index:0,part:0,distance:0})
 assert.equal(pickInnerSegment(paths,[5,2.8],2).index,1)
 assert.equal(pickInnerSegment(paths,[5,2.8],2,['P']).index,0)
 assert.equal(pickInnerSegment(paths,[10,4],1,['N']),undefined)
 assert.equal(pickInnerSegment(paths,[5,2.8],2,[]),undefined)
 assert.equal(pickInnerSegment(paths,[12,6],2),undefined)
 assert.equal(pickInnerSegment(paths,[-1,1],2).distance,2)
})
test('coordinate entry accepts Chinese punctuation in either corner order and rejects ambiguous boxes',()=>{
 const bounds=[8700,-10300,8800,-10200],area=[8730,-10249,8770,-10225]
 const parse=(str,used=[])=>readInnerBox(str,bounds,used)
 const raw=' 8770， −10225, 8730.00  -10249 '
 assert.deepEqual(parse(raw),area)
 assert.deepEqual(parse(bounds.join(',')),bounds)
 assert.deepEqual(parse('8730.25 -10249 8770.5 -10225'),[8730.25,-10249,8770.5,-10225])
 for(const bad of ['',',8730 -10249 8770 -10225','8730,, 8770 -10225','8730 -10249 8770 -10225,',
  '8730 -10249 8770 -10225mm','8.73e3 -10249 8770 -10225','8730 -10249 NaN -10225',
  '8730 -10249 8730 -10225','8730 -10225 8770 -10225','8600 -10249 8770 -10225','8730 -10249 8770 -10190'])
  assert.throws(()=>parse(bad))
 assert.throws(()=>parse(raw,[area]),/相同/)
 assert.throws(()=>parse(raw,Array(4).fill(bounds)),/四个/)
 const html=innerPage({jobs:[]},[])
 assert.doesNotMatch(html,/\/\*(?:PICK|BOX|DATA|ANCHORS|DIM|TICKET)\*\//)
 assert.match(html,/readInnerBox\(coords\.value,d\.box,zones\)/)
 assert.match(html,/!coords\.value\.trim\(\)/)
})

test('zone dimension touches the copper edge and refuses inconsistent or stale clearances',()=>{
 const box=[8730,-10249,8770,-10225]
 const mark=innerDimension([8715,-10265],[8971,-10265],box,4.2,13.9)
 assert.deepEqual(mark,{edge:[8750,-10249],copper:[8750,-10262.9]})
 assert.equal(innerDimension([8715,-10265],[8971,-10265],box,4.2,16),undefined)
 assert.deepEqual(innerDimension([2,2],[2,7],[6,4,9,8],2,3),{copper:[3,6],edge:[6,6]})
 assert.deepEqual(innerDimension([0,0],[3,4],[6,8,8,10],2,4),{copper:[3.6,4.8],edge:[6,8]})
 assert.equal(innerDimension([0,0],[1,0],[0,0,1,1],2,0),undefined)
})
test('fanout transition must be uniform, confined to the via, and accepted by both width rules',()=>{
 const all={A:[{r:2.45,layer:1},{r:2.45,layer:1},{via:true,r:8}],B:[{r:2.1,layer:1}]}
 const result=(shapes=all,rule={},track={})=>fanoutWidths(['A','B'],shapes,4.2,
  {stroMin:4,stroMax:7,stroDef:4.2,...track},{min:4.2,max:9,default:4.2,...rule})
 assert.deepEqual(result(),[{net:'A',topMil:4.9,innerMil:4.2,segments:2}])
 for(const patch of [{r:2.05},{r:NaN},{r:2.1},{layer:2}]){
  assert.throws(()=>result({...all,A:all.A.with(1,{...all.A[1],...patch})}))
 }
 assert.throws(()=>result(all,{max:4.8}))
 assert.throws(()=>result(all,{}, {stroMax:4.8}))
 assert.throws(()=>result(all,{default:4.4}))
 assert.throws(()=>result({B:all.B}))
 assert.throws(()=>result({...all,A:[{r:4.1,layer:1}]},{},{stroMax:10}))
 assert.deepEqual(result({A:all.B,B:all.B}),[])
})
test('a width review cannot be omitted, moved to a different net, or inferred for a legacy job',()=>{
 const board={source:'s',sheets:'d',group:'B/2',avoid:[]}
 const report={...board,transitions:[{net:'X',topMil:4.9,innerMil:4.2,segments:2}]}
 const legacy=innerTicket(board),reviewed=innerTicket(report)
 assert.ok(!Object.hasOwn(legacy,'reviewedWidths'))
 checkInnerTicket(reviewed,report)
 assert.throws(()=>checkInnerTicket(legacy,report))
 assert.throws(()=>checkInnerTicket(reviewed,board))
 reviewed.reviewedWidths[0].net='Y'
 assert.equal(report.transitions[0].net,'X')
 assert.throws(()=>checkInnerTicket(reviewed,report))
 const page=innerPage(report,[])
 assert.match(page,/widthConfirm/)
 assert.ok(page.includes(innerTicket.toString()))
 assert.match(page,/reviewedWidths:structuredClone\(report.transitions\)/)
})

const pad={id:'P',layer:12,plated:true,x:0,y:0,dx:0,dy:0,angle:90,holeAngle:0,pad:['OVAL',30,18],hole:['SLOT',9,18]}
const slot={slot:true,xy:[0,0],diameter:9,length:18,angle:90}
const oval={xy:[0,0],kind:'OVAL',w:18,h:30}
test('oval and rectangular obstacles must match rotated apertures and plated drills one to one',()=>{
 const run=(p={},d={},f={})=>throughObstacle({...pad,...p},[{...oval,...f}],[],[{...slot,...d}])
 const v=run()
 assert.ok(v.slot&&v.r>Math.hypot(30,18)/2&&v.layer===null&&!v.net)
 const rect=run({pad:['RECT',30,18],hole:['ROUND',9]},{slot:false,length:9},{kind:'RECT'})
 assert.equal(rect.kind,'RECT')
 for(const change of [{angle:45},{pad:['RECT',30,18]},{dx:.02},{plated:false},{layer:1},{hole:['ROUND',9]}])
  assert.throws(()=>run(change))
 for(const change of [{slot:false},{diameter:12},{length:16},{angle:0},{xy:[.002,0]}])assert.throws(()=>run({},change))
 for(const change of [{kind:'RECT'},{h:31},{w:30},{matched:true},{xy:[.1,0]}])assert.throws(()=>run({},{},change))
 assert.throws(()=>throughObstacle(pad,[oval],[],[slot,slot]))
})
test('curved polygon pads require matching closed positive CAM regions and a physical guard',()=>{
 const raw=[-10,0,'ARC',180,10,0,'ARC',180,-10,0]
 const g={a:[0,0],r:10.02,layer:null,reason:'多边形焊盘包络'}
 const pp={...pad,pad:['POLYGON',raw]}
 const run=(regions,guard=g)=>throughObstacle(pp,[],regions,[slot],guard)
 const path=mountPath(raw),region={path}
 assert.ok(path.length>50&&run([region]).r>=10.02)
 assert.throws(()=>run([region]))
 assert.throws(()=>run([{path},{path}]))
 assert.throws(()=>run([{path:path.map(([x,y])=>[x+.09,y])}]))
 assert.throws(()=>run([{path}],{...g,r:7}))
 assert.throws(()=>run([{path}],{...g,layer:15}))
 for(const bad of [[0,0,1,1],[0,0,'L',1,1,1,0,0,1],[0,0,'ARC',360,2,0,0,0],['R',1,1,2,2,0,0]])assert.throws(()=>mountPath(bad))
})
test('pad Gerbers accept separate flashes and contours but refuse polarity and broken sections',()=>{
 const section=['G04 Scale: 100 percent, Rotated: No, Reflected: No*','%MOMM*%','%FSLAX45Y45*%','%ADD10R,0.1X0.2*%',
  'G75*','G04 Pad Start*','G54D10*','G01X0Y0D03*','G36*','G01X0Y0D02*','G01X2540Y0D01*',
  'G01X2540Y2540D01*','G01X0Y0D01*','G37*','G04 Pad End*','M02*'].join('\n')
 const [p]=padRegions(section,[8,10])
 assert.deepEqual(p.bounds,[8,10,9,11])
 for(const [src,to] of [['G75*','%LPC*\nG75*'],['G37*',''],['G01X0Y0D01*','G01X0Y10D01*'],['G04 Pad End*',''],['D03*','D01*']])
  assert.throws(()=>padRegions(section.replace(src,to)))
})

const contour={kind:'KEEP_OUT',guard:true,track:true,layer:15,reason:'实心铜区',r:0,padding:.1,
 vertices:[[0,0],[95,0],[95,35],[35,35],[35,95],[0,95],[0,0]],left:-.1,right:95.1,low:-.1,high:95.1}
test('concave guards preserve fill, edge setback and corners independently in raster and exact checks',()=>{
 const exact=innerGuard(contour,15,true)
 assert.ok(exact.contour)
 const raster=guard=>channelGrid({...blank,guards:[guard]},[link('D',[0,0],[96,96])],rule,[],true)
 const map=raster(exact)
 for(const xy of [[20,20],[35,45],[70,49],[49,70],[20,67],[95,12]])assert.equal(map.mask[map.index(xy)],1)
 for(const xy of [[70,50],[50,70],[80,80]])assert.equal(map.mask[map.index(xy)],0)
 const check=(a,b)=>{
  const net='D',path=[a,b],targetMil=Math.hypot(a[0]-b[0],a[1]-b[1])
  return innerClearance([{net,path,link:link(net,a,b)}],15,{...rule,targetMil,toleranceMil:1},
   {db:{...blank,guards:[exact]},box:[-40,-40,150,150],holes:[],contacts:[]})
 }
 check([60,49.1],[85,49.1])
 assert.throws(()=>check([60,49.09],[85,49.09]),/多边形/)
 assert.throws(()=>check([10,10],[80,10]),/多边形/)
 assert.throws(()=>check([-20,20],[115,20]),/多边形/)
 for(const bad of [innerGuard(contour,15),innerGuard({...contour,vertices:contour.vertices.slice(1)},15,true),
  innerGuard({...contour,vertices:[[0,0],[95,95],[95,0],[0,95],[0,0]]},15,true),
  innerGuard({...contour,manual:true},15,true),innerGuard({...contour,padding:1},15,true)]){
  assert.ok(!bad.contour)
  const rect=raster(bad)
  assert.equal(rect.mask[rect.index([80,80])],1)
 }
})

test('a strobe guide cannot open an obstacle or carry its attraction over to another request',()=>{
 const D=link('D',[0,0],[120,0]),obstacle={...line([60,0],[60,0]),via:true,r:8}
 const grid=channelGrid({...blank,shapes:[obstacle]},[D],rule)
 const first=grid.solve(D,[]).path
 const path=grid.solve(D,[],{pull:[line([0,0],[120,0])],gain:3,bias:1}).path
 assert.ok(path.length>2)
 for(let i=1;i<path.length;i++)assert.ok(lineDistance(path[i-1],path[i],obstacle.a,obstacle.b)>=14)
 assert.deepEqual(grid.solve(D,[]).path,first)
})

test('turning guides and escape order depend on geometry and survive relabeling',()=>{
 const bank=(x,y)=>({lane:{strobe:['s','t']},links:Array.from({length:8},(_,i)=>
  link('wire'+i,[x+Math.floor(i/2)*30, i%2?-30:0],[1300+(i%2)*70,y+i*32]))})
 const high=bank(0,880),low=bank(160,600)
 const db={shapes:[line([40,10],[40,440],'s'),line([52,10],[52,440],'t'),line([96,484],[576,484],'t')]}
 const pr=turnProfile(high,db,rule)
 assert.ok(pr?.flat)
 assert.equal(turnProfile(high,{shapes:db.shapes.slice(1)},rule),undefined)
 const split=turnPartition(low,high,null,pr,rule,[-100,-200,1600,1300])
 assert.equal(split.reserve.length,5)
 assert.ok(split.reserve.every(q=>q.layer===15&&q.r===0&&!q.net))
 assert.equal(turnPartition(high,low,null,pr,rule,[-100,-200,1600,1300]),undefined)
 assert.equal(turnPartition(low,high,pr,pr,rule,[-100,-200,1600,1300]).reserve.length,1)
 const order=turnOrders(high.links)
 assert.deepEqual(order[0].map(t=>t.net),['wire3','wire1','wire2','wire0','wire5','wire4','wire6','wire7'])
 for(const row of order)assert.equal(new Set(row).size,8)
 const rename=high.links.toReversed().map((t,i)=>({...t,net:'x'+i}))
 assert.deepEqual(turnOrders(rename).map(row=>row.map(t=>t.at)),order.map(row=>row.map(t=>t.at)))
})
