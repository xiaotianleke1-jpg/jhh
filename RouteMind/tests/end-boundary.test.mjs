import test from 'node:test'
import assert from 'node:assert/strict'
import {localBoundary} from '../skills/routemind/scripts/end-boundary.mjs'
import {copperDifference,splitEndRequest,trackEndPage} from '../skills/routemind/scripts/track-ends.mjs'
const gerber=(d=0)=>[
 '%MOMM*%','%FSLAX45Y45*%','%ADD10C,0.2032*%','G75*','G04 Copper Start*','G36*',
 'G01X0Y0D02*','G01X1000Y'+(100+d)+'D01*','G01X2000Y0D01*','G01X0Y0D01*','G37*',
 'G54D10*','G01X0Y0D02*','G03X1000Y'+(1000+d)+'I0J1000D01*',
 'G03X2000Y0I'+(1000+d)+'J0D01*','G04 Copper End*','M02*'
].join('\n')
function compare(a,b,origin=[0,0]){
 const edits=copperDifference(a.split('\n'),b.split('\n'),origin)
 return localBoundary(a,b,origin,edits.changes??[])
}
test('includes the next segment after an endpoint changes, plus both curved strokes',()=>{
 const review=compare(gerber(),gerber(1))
 assert.equal(review.segments.length,4)
 assert.deepEqual(review.segments.map(t=>t.inherited),[false,true,false,false])
 assert.deepEqual(review.segments.map(t=>t.widthMil),[0,0,8,8])
 assert.ok(review.extentMil>4&&review.boundMicrons>.01&&review.boundMicrons<.05)
 assert.equal(review.segments[3].curves[1].length,17)
 assert.notEqual(review.fingerprint,compare(gerber(),gerber(1),[1,0]).fingerprint)
})
test('arc radius mismatch, long turn, different aperture, polarity, open region and offset fail closed',()=>{
 const before=gerber(),next=gerber(1)
 for(const changed of [
  next.replace('J1000D','J2000D'),next.replace('G03X1000','G02X1000'),
  next.replace('0.2032','0.33'),next.replace('G75*','%LPC*%'),
  next.replace('X0Y0D01','X1Y0D01'),next.replace('X2000Y0I','X2001Y0I'),
  next.replace('X1000Y101','X1000Y155'),next.replace('I1001J','I980J')
 ]){
  assert.throws(()=>compare(before,changed))
 }
 assert.throws(()=>compare(before,next,[100,0]),/范围/)
 assert.throws(()=>localBoundary(before,next,[0,0],[]))
})
test('local request binds the full digest and requires a second pass',()=>{
 const reviewPour={fingerprint:'a'.repeat(64),acceptLocalChange:true,repeatOnCopy:true}
 const base={action:'review-track-end',trim:.8}
 assert.deepEqual(splitEndRequest({...base,reviewPour}),{base,reviewPour})
 for(const v of [null,{},undefined,{...reviewPour,repeatOnCopy:false},{...reviewPour,fingerprint:'ffff'},
  {...reviewPour,acceptLocalChange:false},{...reviewPour,limit:100}])assert.throws(()=>splitEndRequest({...base,reviewPour:v}))
 const html=trackEndPage({sites:[]},undefined,{x:'</script><script>alert(1)</script>'})
 assert.ok(!html.includes('<script>alert'))
 new Function(html.split('<script>')[1].split('</script>')[0])
})
