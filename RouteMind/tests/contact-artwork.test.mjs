import test from 'node:test'
import assert from 'node:assert/strict'
import {contactLayer,contactArtwork} from '../skills/routemind/scripts/contact-artwork.mjs'
const board=(offset=0,repeats=0)=>`G04 Scale: 100 percent, Rotated: No, Reflected: No*
%FSLAX45Y45*%
%MOMM*%
%ADD10C,0.0508*%
G75*
G04 Copper Start*
G36*
G01X0Y0D02*
${'G01X0Y0D01*\n'.repeat(repeats)}G01X${2540+offset}Y0D01*
G01X2540Y2540D01*
G01X0Y0D01*
G37*
G54D10*
G01X0Y0D02*
G01X2540Y0D01*
G04 Copper End*
G04 Via Start*
G01X0Y0D03*
G04 Via End*
M02*`
const origin=[10,-35],sites=[{from:origin,to:[15,-35]}]
test('report boundary changes separately from via flashes and repeated zero length fill edges',()=>{
 const a=board(),b=board(0,3).replace('X0Y0D03','X12700Y0D03')
 const delta=contactLayer(a,b,origin,sites)
 assert.deepEqual(delta.repeats,[0,3])
 assert.ok(delta.changed)
 assert.deepEqual(delta.fill,{removed:0,added:0,outside:0})
 assert.equal(delta.extent,0)
 const change=contactLayer(a,board(2540),origin,sites)
 assert.deepEqual(change.fill,{removed:2,added:2,outside:0})
 assert.equal(change.extent,2)
 const pair=x=>({origin,layers:new Map([[1,x],[2,a]])})
 const whole=contactArtwork(pair(a),pair(board(2540)),sites)
 assert.equal(whole.outside,0)
 assert.deepEqual(whole.layers,[{id:1,...change}])
})
test('stroke width, arcs and remote zero length strokes cannot be hidden by matching endpoints',()=>{
 const a=board()
 const b=a.replace('G04 Copper End*','G01X101600Y0D01*\nG01X101600Y0D01*\nG04 Copper End*')
 const c=contactLayer(a,b,origin,[{from:[9,-35],to:origin}])
 assert.deepEqual(c.stroke,{removed:0,added:2,outside:2})
 assert.equal(c.extent,41)
 assert.deepEqual(c.outside[0].to,[50,-35])
 const arc=a.replace('G04 Copper End*','G02X2540Y0I0J66040D01*\nG04 Copper End*')
 const d=contactLayer(a,arc,origin,sites)
 assert.equal(d.stroke.outside,1)
 assert.deepEqual(d.outside[0].center,[11,-9])
 assert.equal(d.outside[0].clockwise,true)
})
test('missing contours, mixed polarity, altered static sections and mismatched layers fail closed',()=>{
 const a=board()
 for(const b of [a.replace('G36*','%LPC*%\nG36*'),a.replace('G04 Copper Start*',''),a.replace('G04 Via End*',''),
  a.replace('G04 Via End*','G04 Via End*\nG01X0Y0D03*'),a.replace('G01X0Y0D01*','G01X5Y0D01*')])
  assert.throws(()=>contactLayer(a,b,origin,sites))
 assert.throws(()=>contactArtwork({origin,layers:new Map([[1,a]])},{origin,layers:new Map([[2,a]])},sites))
 assert.throws(()=>contactLayer(a,a,origin,[]))
})
