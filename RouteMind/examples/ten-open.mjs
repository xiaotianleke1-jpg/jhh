// Only the locally rebuilt open A-channel exercise. A different native
// save can reissue two session stamps and the opaque IDs of filled
// polygons. Keep all physical drawing data (including the filled paths)
// in the fingerprint. Representation checks precede any normalization.
import assert from 'node:assert/strict'
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {interruptByteBank,memorySheets} from './ten-fixtures.mjs'

const fixture='6ea191fed3c60ef95a02a1092acc997735f3d10a05970b56d2da2304cc478acb'
export function fixedDrawing(src){
 const ids=new Set(),docs=new Set(),rows=src.split('\n')
 const normalize=(line,i)=>{
  if(!/^\{"type":"(?:DOCHEAD|POURED)",/.test(line))return line
  const stop=line.endsWith('|')?'|':''
  assert.ok(stop||i===rows.length-1)
  const pos=line.indexOf('||'),head=line.slice(0,pos),body=line.slice(pos+2,line.length-stop.length)
  const h=JSON.parse(head),d=JSON.parse(body)
  assert.ok(pos>0&&JSON.stringify(h)===head&&JSON.stringify(d)===body,'样板含非标准或重复字段')
  if(h.type==='POURED'){
   assert.ok(Array.isArray(d.pourFill)&&d.pourFill.length)
   for(const block of d.pourFill){
    assert.ok(/^[0-9a-f]{16}$/.test(block.id)&&!ids.has(block.id)&&Array.isArray(block.path))
    ids.add(block.id)
    block.id='*'
   }
  }else if(['FONT','PCB'].includes(d.docType)){
   assert.ok(!docs.has(d.docType)&&/^[0-9a-f]{16}$/.test(d.client)&&Number.isSafeInteger(d.updateTime)&&
    /^\d{13}$/.test(d.version)&&Object.hasOwn(d,'user')===(d.docType==='PCB')&&stop)
   docs.add(d.docType)
   d.client='*'
   d.updateTime=0
   d.version='*'
   d.user='*'
  }else return line
  return head+'||'+JSON.stringify(d)+stop
 }
 const result=sha(rows.map(normalize).join('\n'))
 assert.ok(docs.size===2&&ids.size===12624,'样板的文档或填充块数量不符')
 return result
}
export function checkFirst(f){
 assert.equal(f.schematic?.digest,memorySheets)
 assert.equal(f.b.digest,sha(f.src))
 assert.equal(fixedDrawing(f.src),fixture,'请使用固定版本 H610 十层改层练习的 64 条 A 通道断线输入')
}
export function interruptBoth(f){
 checkFirst(f)
 const {src:gap,removed}=interruptByteBank(f,'B',0,64)
 assert.equal(removed,4314)
 const both=parseBoard(gap),discard=both.items.get('e28005'),retain=both.items.get('e25958')
 assert.ok(discard.via&&retain.via&&discard.net==='M_DATA_B59'&&retain.net===discard.net)
 // Exactly the same locked pair as the independent B59 experiment.
 assert.equal(sha(both.rows[discard.index]),'02bc31b78151b64dacd4c770d4f082a08fc737e1acc100f347a66103232dc1a0')
 assert.equal(sha(both.rows[retain.index]),'73a2842d6e4d406c4883b00ac71824c62a619247cf17cc4487324bf6aeaea56a')
 const src=both.rows.filter((_,i)=>i!==discard.index).join('\n'),b=parseBoard(src)
 assert.equal(b.inventory.VIA,6645)
 assert.equal(b.inventory.LINE,24019)
 assert.equal(b.inventory.POURED,111)
 assert.ok(!b.shapes.some(t=>!t.via&&/^M_DATA_[AB]\d+$/.test(t.net)&&t.layer!==1))
 return {src,b}
}
