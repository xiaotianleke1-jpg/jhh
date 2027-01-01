import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkContinuation} from '../examples/ten-spacing.mjs'
import {widthEvidence} from '../examples/ten-comparison.mjs'

const read=()=>JSON.parse(readFileSync(new URL('../evidence/ten-width-continuation.json',import.meta.url),'utf8'))
test('a single post-width continuation binds format, spacing and projection to the same drawing',()=>{
 const v=read(),w=widthEvidence()
 assert.equal(v.compat.source,w.summary.final)
 assert.equal(v.spacing.source,v.compat.candidate)
 const checked=checkContinuation(v)
 assert.deepEqual(checked.format,[1384,0])
 assert.deepEqual(checked.drc,[1063,1056])
 assert.deepEqual(checked.remaining,{'SMD Pad to Track':17,'Hole to Hole':990,'SMD Pad to SMD Pad':48,'Netlist Error':1})
 assert.equal(checked.status,'HOLD')
 assert.equal(checked.fullMil,w.plane.full.interiorMil)
})
test('reject a stale link, a hidden finding or a different final projection',()=>{
 for(const edit of [
  v=>v.spacing.source=v.compat.source,
  v=>v.compat.restored=v.spacing.hash,
  v=>v.spacing.ratlines[1]++,
  v=>v.spacing.overlaps=0,
  v=>v.spacing.minimumMil=v.spacing.ruleMil,
  v=>v.compat.cam.matching--,
  v=>v.proof.segments--,
  v=>v.proof.drc['Netlist Error']=0,
  v=>v.proof.fullMil+=.000001,
  v=>v.intervalsCompared=false,
  v=>v.proof.unchangedLengths=false,
  v=>v.compat.status='PASS'
 ]){
  const v=read();edit(v)
  assert.throws(()=>checkContinuation(v))
 }
})
