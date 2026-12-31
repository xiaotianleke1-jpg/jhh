// The 3.x physical order is encoded by PCB LAYER_PHYS.zIndex. ID 2 is
// the bottom and 12 denotes a multilayer pad, never a routing layer.
import {isDeepStrictEqual as same} from 'node:util'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const copper=new Set(['TOP','BOTTOM','SIGNAL','PLANE','INTERNAL'])
const inner=id=>Number.isInteger(id)&&id>=15&&id<=44
const core=id=>Number.isInteger(id)&&id>=361&&id<=391
const high=id=>inner(id)&&id>=19||core(id)&&id>=366
const active=b=>[...b.layers].filter(([,type])=>copper.has(type)).map(([id])=>id)

export function deepStack(b){
  return active(b).length>6||active(b).some(high)||b.physical?.some(p=>high(p.id))===true
}

// The older four/six layer import path also handles drawings with an
// incomplete physical section. Do not extend that fallback to deep stacks.
export function routingStack(b){
  const ids=active(b)
  check([4,6,8,10].includes(ids.length)&&b.layers.get(1)==='TOP'&&b.layers.get(2)==='BOTTOM'&&
    ids.every(id=>!b.lockedLayers.has(id)&&(id===1||id===2||inner(id)&&b.layers.get(id)==='SIGNAL')),
    '需要未锁定的四、六、八或十层信号叠层，不支持负片内电层')
  const order=[1,...Array.from({length:ids.length-2},(_,i)=>i+15),2]
  check(order.every(id=>ids.includes(id)),'信号叠层缺失或编号不连续')
  if(!deepStack(b))return {order}
  check([8,10].includes(ids.length)&&order.every(id=>b.layerUse?.get(id)===true),'八层或十层叠层未完整启用')
  const physical=b.physical??[]
  check(physical.length&&physical.every(p=>Number.isSafeInteger(p.id)&&Number.isSafeInteger(p.zIndex))&&
    new Set(physical.map(p=>p.id)).size===physical.length,'物理叠层编号缺失或重复')
  const layers=physical.filter(p=>p.id===1||p.id===2||inner(p.id)||core(p.id)).sort((a,b)=>a.zIndex-b.zIndex)
  check(layers.length===2*ids.length-1&&layers.every((l,i)=>
    (i%2?core(l.id):l.id===order[i/2])&&Number.isFinite(l.thickness)&&l.thickness>0&&(!i||layers[i-1].zIndex<l.zIndex)),
    '物理叠层与启用层不符，请核对铜层、介质厚度和 zIndex')
  check(!b.lockedLayers.has(12)&&!b.deleted,'叠层含多层锁定或删除记录，请先另存并核实')
  for(const item of b.items.values()){
    if(item.type==='VIA'){
      const v=item.value
      check(item.via===true&&v.viaType==='NORMAL'&&!v.unusedInnerLayers?.length&&!v.ruleName,
        '八层或十层改线只接受完整通孔，不支持盲埋孔或缺层焊环')
    }else if(inner(item.value.layerId))check(ids.includes(item.value.layerId),'停用铜层上仍有走线')
  }
  return {order,layers}
}

// A native getAllLayers result includes disabled layers and uses status 2
// for hidden layers. The host physical stack can lag behind a layer edit.
export function verifyNativeStack(b,raw){
  if(!deepStack(b))return
  const {order,layers}=routingStack(b),h=raw?.stack
  check(raw?.source===b.digest&&raw.target?.uuid===b.uuid&&h?.unit==='mil'&&Array.isArray(h.active)&&
    same(h.active.toSorted((a,b)=>a-b),order.toSorted((a,b)=>a-b)),'原生启用铜层不符，需重新打开副本')
  check(Array.isArray(h.layers)&&h.layers.length===layers.length&&h.layers.every((v,i)=>{
    const p=layers[i]
    return v.layerId===p.id&&v.zIndex===p.zIndex&&v.kind===(i%2?'dielectric':'copper')&&
      Number.isFinite(v.thickness)&&v.thickness>0&&Math.abs(v.thickness-p.thickness)<.001
  }),'原生物理叠层与文件不符，停止改线')
  return {order,dielectrics:layers.length-order.length}
}
