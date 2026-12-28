// Additional proof for a component with *only* round, unnumbered NPTHs
// besides its numbered contacts. This never assigns a pin to a hole.
// Call with the disk/host links, drill and flying-probe evidence already
// cross-checked by camInspection, and aliases from matchSheets.
import {isDeepStrictEqual as eq} from 'node:util'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const vacant={name:'',number:'',net:'',pinClass:'',pinDifferentialPairClass:''}
export function channelHoles({part,host,footprint,pads,board,sheet,aliases}){
 check(host&&host.locked===false&&part.locked===false&&host.layer===1&&part.layerId===1&&
  !part.pinSwapInfo&&!part.pinSwap&&!part.layerIdReplacements&&!part.groupId&&!part.groupID&&!part.partitionId&&
  !part.attrs['Group ID']&&!part.attrs['Reuse Block']&&part.attrs['Unique ID']===host.uid,
  '无编号孔所在器件的锁定、分组或引脚交换状态待查')
 check(eq(board[''],vacant)&&!Object.hasOwn(sheet,'')&&Object.keys(sheet).length>0&&
  Object.keys(sheet).length+1===Object.keys(board).length,'无编号引脚不是独立的空网占位')
 const contacts=new Map(),blanks=[],seen=new Set()
 const native=new Map(host.pads.map(t=>[t.id,t]))
 const records=footprint.filter(t=>t.h.type==='PAD'),defs=new Map(records.map(t=>[t.h.id,t.v]))
 check(records.length===defs.size&&pads.length===native.size&&pads.length===host.pads.length&&
  pads.length===defs.size,'封装和实体焊盘清单不一致')
 for(const p of pads){
  const t=native.get(p.hostId),local=p.hostId.slice(host.id.length),v=defs.get(local)
  check(t&&v&&t.parent===host.id&&p.id===host.id+'/'+local&&p.hostId===host.id+local&&
   !seen.has(p.hostId)&&p.ref===host.ref&&p.num===t.num&&t.num===v.num&&t.net===p.net&&
   t.x===p.actual[0]&&t.y===p.actual[1]&&Number.isFinite(t.x)&&Number.isFinite(t.y),'封装、原生焊盘或孔位未能逐一对应')
  seen.add(p.hostId)
  if(p.num){
   check(!contacts.has(p.num)&&p.layer===1&&!p.hole&&t.layer===1&&!v.hole,'有编号焊盘重复或包含通孔')
   contacts.set(p.num,p.net)
   continue
  }
  const d=v.hole?.width
  check(p.net===''&&p.layer===12&&p.plated===false&&p.hole==='ROUND'&&t.plated===false&&t.layer===12&&
   t.dx===0&&t.dy===0&&v.layerId===12&&v.plated===false&&v.locked===false&&!v.groupId&&!v.partitionId&&
   v.netName===''&&v.padType==='NORMAL'&&!v.specialPad?.length&&v.padOffsetX===0&&v.padOffsetY===0&&
   Number.isFinite(d)&&d>0&&v.hole.height===d&&v.hole.holeType==='ROUND'&&v.defaultPad?.padType==='ELLIPSE'&&
   v.defaultPad.width===d&&v.defaultPad.height===d&&eq(t.pad,['ELLIPSE',d,d])&&eq(t.hole,['ROUND',d]),
   '只允许与焊盘同径且未分配网络的非金属化圆孔')
  blanks.push({local,xy:[t.x,t.y],diameterMil:d})
 }
 check(blanks.length&&new Set(blanks.map(t=>JSON.stringify(t.xy))).size===blanks.length&&
  contacts.size===Object.keys(sheet).length,'无编号孔重叠或编号焊盘总数不符')
 let renamed=0
 for(const [n,t] of Object.entries(sheet)){
  const q=board[n]
  check(n&&t.number===n&&q?.number===n&&typeof q.net==='string'&&typeof t.net==='string'&&
   contacts.get(n)===q.net&&(q.net===t.net||q.net.startsWith('$')&&t.net.startsWith('$')&&aliases.get(q.net)===t.net),
   '编号焊盘与图纸引脚或网络端点不符')
  if(q.net!==t.net)renamed++
 }
 return {numbered:contacts.size,aliases:renamed,holes:blanks.sort((a,b)=>a.local.localeCompare(b.local,'en',{numeric:true}))}
}
