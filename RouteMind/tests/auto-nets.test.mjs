import test from 'node:test'
import assert from 'node:assert/strict'
import {channelHoles} from '../skills/routemind/scripts/channel-holes.mjs'
import {identityRequest} from '../skills/routemind/scripts/identifiers.mjs'
import {aliasRecords} from '../skills/routemind/scripts/alias-records.mjs'
import {approveAliases,compareProbeNets,projectedBoard,aliasPage} from '../skills/routemind/scripts/auto-nets.mjs'

function fixture(){
 const part={locked:false,layerId:1,attrs:{'Unique ID':'u'}}
 const pads=[{id:'x/1',hostId:'x1',actual:[0,1],num:'A',ref:'U',layer:1,net:'$2N4'},
  {id:'x/2',hostId:'x2',actual:[8,5],num:'',ref:'U',layer:12,net:'',hole:'ROUND',plated:false}]
 const host={ref:'U',uid:'u',id:'x',locked:false,layer:1,pads:pads.map(t=>({id:t.hostId,x:t.actual[0],y:t.actual[1],
  parent:'x',num:t.num,net:t.net,layer:t.layer,dx:0,dy:0,plated:false,pad:['ELLIPSE',50,50],hole:['ROUND',50]}))}
 const blank={num:'',layerId:12,netName:'',locked:false,padType:'NORMAL',plated:false,hole:{holeType:'ROUND',width:50,height:50},
  defaultPad:{padType:'ELLIPSE',width:50,height:50},padOffsetX:0,padOffsetY:0}
 const footprint=[{h:{type:'PAD',id:'1'},v:{num:'A'}},{h:{type:'PAD',id:'2'},v:blank}]
 const board={A:{number:'A',net:'$2N4'},'':{name:'',number:'',net:'',pinClass:'',pinDifferentialPairClass:''}}
 const sheet={A:{number:'A',net:'$2N5'}}
 return {part,host,footprint,pads,board,sheet,aliases:new Map([['$2N4','$2N5']])}
}
test('a channel may preserve separately verified round NPTHs without inventing a pin',()=>{
 const q=fixture()
 const v=channelHoles(q)
 assert.deepEqual(v,{numbered:1,aliases:1,holes:[{local:'2',xy:[8,5],diameterMil:50}]})
 for(const change of [q=>q.board[''].net='A',q=>q.sheet['']={},q=>q.host.locked=true,q=>q.part.pinSwapInfo={},
  q=>q.host.pads[1].plated=true,q=>q.host.pads[1].pad[2]++,q=>q.footprint[1].v.hole.holeType='SLOT',
  q=>q.pads[1].net='VCC',q=>q.pads[1].actual[0]++,q=>q.aliases.clear(),q=>q.pads.pop(),
  q=>q.footprint[0].v.hole={},q=>q.host.pads[1].dx=2,q=>q.footprint[1].v.locked=true]){
  const altered=fixture();change(altered);assert.throws(()=>channelHoles(altered))
 }
})
test('hole approval is specific to the selected component and bound to the request',()=>{
 const x={uid:'u',npth:channelHoles(fixture())},y={uid:'v'}
 const t={action:'repair-identifiers',channels:[x,y],devices:[]}
 assert.throws(()=>identityRequest(t,t))
 assert.deepEqual(identityRequest(t,{...t,confirmUnnumbered:true}),[x,y])
 assert.deepEqual(identityRequest(t,{...t,channels:[y]}),[y])
 assert.throws(()=>identityRequest(t,{...t,channels:[y],confirmUnnumbered:true}))
 const v=structuredClone(t);v.channels[0].npth.holes[0].xy[0]++
 assert.throws(()=>identityRequest(t,{...v,confirmUnnumbered:true}))
})
const key=JSON.stringify
const line=(type,id,data)=>key({type,id})+'||'+(data?key(data):'')+'|'
const head=line('DOCHEAD','board',{docType:'PCB'})
const net=(name,active=true)=>line('NET',key(['NET',name]),active?{netType:null,retLine:true}:null)
const pad=(n,name)=>line('PAD_NET',key(['PAD_NET','x',n,'p'+n]),{padNet:name})
const fill=(a,b)=>line('FILL','f',{netName:'',isBridgingCopper:true,networkList:[a,b],locked:false})
const rule=(n,v={})=>line('RULE_SELECTOR',key(['RULE_SELECTOR',['NET',n]]),{ruleOrder:4,ruleKeyValue:v,copperValue:{},innerPlaneValue:{}})
const a='$1N1',b='$1N2',c='$1N3'
test('chains and cycles rename in a single pass without joining unrelated nets',()=>{
 const input=[head,net(a),net(b),pad('1',a),pad('2',b),rule(a),rule(b),fill(a,b)]
 for(const dest of [c,a]){
  const result=aliasRecords(input,[[a,b],[b,dest]])
  assert.deepEqual(result.candidate.split('\n'),[head,net(b),net(dest),pad('1',b),pad('2',dest),rule(b),rule(dest),fill(b,dest)])
  assert.deepEqual(result.bridges,[{id:'f',from:[a,b],to:[b,dest]}])
  assert.equal(result.contacts.size,2)
 }
 assert.throws(()=>aliasRecords(input,[[a,c],[b,c]]))
 assert.throws(()=>aliasRecords(input,[[a,b]]))
})
test('old destination keys may be restored only under a neutral, unique rule',()=>{
 const input=[head,net(a),pad('1',a),net(b,false)]
 const apply=extra=>aliasRecords([...input,...extra],[[a,b]])
 assert.deepEqual(apply([rule(b)]).candidate.split('\n'),[head,net(a,false),pad('1',b),net(b),rule(b)])
 for(const other of [[],[rule(b,{TRACK:'high'})],[rule(b),net(b)],[rule(a),rule(b)],[rule(b),rule(b)]])
  assert.throws(()=>apply(other))
})
test('unknown references, group membership, user names and locked copper prevent renaming',()=>{
 const input=[head,net(a),pad('1',a)]
 const change=(patch,kind='LINE')=>line(kind,'l',{netName:a,layerId:1,locked:false,...patch})
 for(const extra of [change({locked:true}),change({groupId:'g'}),change({note:a}),change({},'UNKNOWN'),
  line('LINE','x',{netName:b}),fill(a,b),net(b),net(a)])
  assert.throws(()=>aliasRecords([...input,extra],[[a,b]]))
 assert.throws(()=>aliasRecords([...input,change({})],[[a,b]],new Set([1])))
 assert.throws(()=>aliasRecords(input,[[a,'VCC']]))
 assert.throws(()=>aliasRecords([head,net('VCC'),pad('3','VCC')],[['VCC',b]]))
})
test('net rules and labels project together and reject collisions',()=>{
 const ruleMap={TrackPhysics:''},netRule=Object.fromEntries([a,b].map(net=>[net,{net,ruleMap}]))
 const input={components:{u:{pinInfoMap:{1:{net:a},2:{net:b}}}},designRule:{netRule}}
 const after=projectedBoard(input,new Map([[a,b],[b,c]]))
 assert.deepEqual(Object.keys(after.designRule.netRule),[b,c])
 assert.deepEqual(after.components.u.pinInfoMap,{1:{net:b},2:{net:c}})
 assert.equal(input.components.u.pinInfoMap[1].net,a)
 netRule[b].ruleMap={TrackPhysics:'special'}
 assert.throws(()=>projectedBoard(input,new Map([[a,b]])))
})
test('a test point may change only its net name, even if its touch point was duplicated',()=>{
 const rows=[[1,'U_1',1,2,'T','DIP',a],[2,'U_1',1,2,'T','DIP',a],[3,'U_2',1,3,'T','SMD','GND']]
 const left={pins:{rows}},right=structuredClone(left),names=new Map([[a,b]])
 right.pins.rows[0][6]=b;right.pins.rows[1][6]=b
 assert.equal(compareProbeNets(left,right,names),2)
 for(const change of [q=>q[0][2]++,q=>q[1][6]=a,q=>q[2][6]=b,q=>q.reverse()]){
  const t=structuredClone(right);change(t.pins.rows);assert.throws(()=>compareProbeNets(left,t,names))
 }
})
test('changing one endpoint approval, locked reference or bridge rejects the complete request',()=>{
 const t={action:'align-auto-nets',aliases:[[a,b]],bridges:[{from:[a,b],to:[b,c]}],locked:['U'],
  confirmEndpoints:true,confirmReferences:true}
 approveAliases(t,structuredClone(t))
 for(const patch of [{aliases:[]},{locked:[]},{bridges:[]},{confirmReferences:false},{confirmEndpoints:false}])
  assert.throws(()=>approveAliases(t,{...t,...patch}))
 assert.ok(!aliasPage({name:'</script><img>'},t).includes('</script><img>'))
})
