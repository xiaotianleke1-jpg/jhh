import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkHole,fixtureRequest,main} from '../examples/ten-dual.mjs'
import {memorySheets} from '../examples/ten-fixtures.mjs'
import {json} from '../skills/routemind/scripts/agent-host.mjs'

const record={...json(new URL('../evidence/ten-jlc.json',import.meta.url)).guided,
 sheets:memorySheets,isolatedSha256:'a'.repeat(64)}
const request=fixtureRequest(record,record.isolatedSha256)
test('十层双通道练习只能在指定公开样板和指定 A 通道结果上复核一对孔',()=>{
 assert.equal(request.acceptPositionChanges,false)
 assert.equal(request.acceptStackRemoval,true)
 assert.equal(request.copyOnly,true)
 assert.deepEqual(request.reviewed.map(t=>t.key),['stack/e25958/e28005'])
 for(const field of ['sheets','source','hash','isolatedSha256'])
  assert.throws(()=>fixtureRequest({...record,[field]:'b'.repeat(64)},record.isolatedSha256))
 for(const invalid of ['','xx',null])assert.throws(()=>fixtureRequest({...record,isolatedSha256:invalid},invalid))
})
const verified={
 type:request.action,status:'HOLD',source:request.sha256,
 retained:[['M_DATA_B59','e25958',[1,20]]],drc:[1064,1063],ratlines:[0,0],overlapCounts:[9,8],
 lockedBefore:6360,lockedAfter:6359,changed:0,removed:1,sites:1,links:0,drills:6645,
 layers:10,viaFlashes:66450,pours:111,formatErrors:1384
}
test('重叠孔回放要求锁定、层、钻孔、逐层闪光及错误数同时吻合',()=>{
 assert.equal(checkHole(verified,request).status,'HOLD')
 for(const field of Object.keys(verified))assert.throws(()=>checkHole({...verified,[field]:null},request))
 for(const wrong of [{retained:[['M_DATA_B59','e28005',[1,20]]]},{ratlines:[0,1]},{viaFlashes:66449},{changed:1},{drills:6644}])
  assert.throws(()=>checkHole({...verified,...wrong},request))
})
test('双通道练习拒绝缺参数和无法识别的模式',()=>{
 for(const args of [[],['--prepare','x'],['--replay','x','y','z'],['--apply','x','y']])
  assert.throws(()=>main(args),/用法/)
})
