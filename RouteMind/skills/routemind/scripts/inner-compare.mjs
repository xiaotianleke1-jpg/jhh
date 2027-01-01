// Read-only diagnosis of independent, already checked runs. Never used to
// accept a routing candidate or to replace the original byte-for-byte proof.
import {readFileSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {isDeepStrictEqual as eq} from 'node:util'
import {fileURLToPath} from 'node:url'
import {sha} from './copper.mjs'
import {json,project} from './agent-host.mjs'
import {camFiles,fileDigests,plotStream} from './cam-files.mjs'
import {checkInnerTicket,checkPairTicket} from './inner-bank.mjs'
import {progressInfo} from './inner-resume.mjs'
import {steps} from './inner-progress.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)

// Only the direct id of a pourFill entry can vary. Require a lossless
// round trip before masking it, so duplicate keys, rounded coordinates,
// whitespace, line endings, nested IDs and array order cannot hide edits.
function fillRow(line,seen,final){
 // The last record of some folder projects is terminated by EOF. Only
 // accept an intact JSON object there. Include the actual terminator in
 // the comparison so truncation or a delimiter change remains visible.
 const at=line.indexOf('||'),tail=line.endsWith('|\r')?'|\r':final&&line.endsWith('}')?'':'|'
 check(at>0&&line.endsWith(tail),'填充记录不完整')
 const header=line.slice(0,at),payload=line.slice(at+2,line.length-tail.length)
 check(JSON.parse(header).type==='POURED','板图存在非铺铜记录变化')
 const data=JSON.parse(payload)
 check(JSON.stringify(data)===payload&&Array.isArray(data.pourFill)&&data.pourFill.length>0,'无法逐字核对填充数据')
 const ids=[]
 for(const entry of data.pourFill){
  check(entry&&typeof entry.id==='string'&&/^[\da-f]{16}$/.test(entry.id)&&!seen.has(entry.id)&&Array.isArray(entry.path),
   '填充块编号重复或格式异常')
  ids.push(entry.id);seen.add(entry.id);entry.id='*'
 }
 return {ids,masked:header+'||'+JSON.stringify(data)+tail}
}

export function compareFilledBoards(original,repeated){
 const before=sha(original),after=sha(repeated)
 const a=original.split('\n'),b=repeated.split('\n')
 check(a.length===b.length,'板图记录数量不同')
 const left=new Set(),right=new Set()
 let rows=0,ids=0
 for(let i=0;i<a.length;i++){
  const changed=a[i]!==b[i]
  if(!changed&&!a[i].startsWith('{"type":"POURED",'))continue
  const x=fillRow(a[i],left,i===a.length-1),y=fillRow(b[i],right,i===b.length-1)
  check(x.masked===y.masked,'第 '+(i+1)+' 行铺铜除编号外还有变化')
  if(!changed)continue
  rows++
  ids+=x.ids.filter((id,j)=>id!==y.ids[j]).length
 }
 check((before===after)===(ids===0),'差异与填充编号不符')
 return {before,after,identical:before===after,changedRows:rows,changedFillIds:ids}
}

export function compareExports(a,b){
 const names=[...a.keys()].sort()
 check(names.length>0&&eq(names,[...b.keys()].sort()),'制版输出文件清单不同')
 const [x,y]=[a,b].map(files=>fileDigests(files))
 const effective=[],unused=[0,0]
 let rawChanges=0,afterTimestamp=0,gerbers=0
 for(const name of names){
  if(a.get(name)!==b.get(name))rawChanges++
  if(x[name]!==y[name])afterTimestamp++
  let result=x[name]
  if(name.startsWith('Gerber_')){
   gerbers++
   const [h,k]=[a,b].map((files,i)=>{
    const {commands,unused:count}=plotStream(files.get(name))
    unused[i]+=count
    // Do not fold even redundant moves when comparing separate runs.
    return fileDigests(new Map([[name,commands]]))[name]
   })
   check(h===k,'实际光绘指令不同 '+name)
   result=h
  }else check(x[name]===y[name],'非光绘输出不同 '+name)
  effective.push([name,result])
 }
 return {files:names.length,gerbers,rawChanges,afterTimestamp,unused,
  matching:names.length,effectiveSha256:sha(JSON.stringify(effective))}
}

function capture(root){
 const read=name=>json(join(root,name))
 const raw=readFileSync(join(root,'recheck.json')),report=JSON.parse(raw.toString('utf8'))
 check(['route-inner-bank','route-inner-pair'].includes(report.type)&&report.status==='HOLD'&&
  [report.source,report.hash,report.isolatedSha256,report.controlSha256,report.sheets].every(digest),
  '缺少有效的内存补线复检记录')
 const ticket=read('selected.json')
 if(report.type==='route-inner-pair')checkPairTicket(ticket,report)
 else checkInnerTicket(ticket,report)
 return {root,report,ticket,hash:sha(raw)}
}

function readOutput({root,report},stage){
 const folder=join(root,stage),expected=stage==='reference'?report.controlSha256:report.isolatedSha256
 const {src,b,schematic,unchanged}=project(folder)
 check(b.digest===expected&&schematic?.digest===report.sheets,'复检记录与测试副本不符 '+stage)
 const net=json(join(folder,'host-net.json')),target=net?.value?.target
 check(net?.ok&&target?.uuid===b.uuid,'导出记录与板图不符')
 const files=camFiles(json(join(folder,'host-cam.json')),target)
 check(files.size===report.files,'制版输出数量不符')
 unchanged()
 return {src,files}
}

// A preserved repour must still reconstruct the very same bytes. A new
// repour may differ only if both its board and its exports are compared.
export function requiredOutputs(before,after,reused){
 check(Number.isInteger(reused)&&reused>=1&&reused<=steps.length,'复用阶段数量无效')
 const expected={...before}
 const compare=['poured']
 if(reused<4)expected.isolatedSha256=after.isolatedSha256
 if(reused<3)compare.push('reference')
 if(reused<2)expected.controlSha256=after.controlSha256
 check(eq(expected,after),'除新重铺板图指纹外还有复检结果不同')
 return compare
}

export function compareRecovery(before,after){
 const baseline=realpathSync(before),recovered=realpathSync(after)
 check(baseline!==recovered,'请选择两份独立的结果')
 const state=progressInfo(recovered)
 check(state.hasResult&&!state.remaining.length,'恢复流程尚未完成')
 const a=capture(baseline),b=capture(recovered)
 check(eq(a.ticket,b.ticket),'两次请求不同')
 const {events,status,source,proposal}=json(join(recovered,'recovery.json'))
 const {resume}=json(join(recovered,'report.json'))
 const reused=events.filter(v=>v.reused===true).length
 check(status==='HOLD'&&source===b.report.source&&proposal===b.report.hash&&reused>0&&
  resume?.reused===reused&&(resume.remainingAtStart??resume.pending)===steps.length-reused&&resume.verified!==false&&
  eq(events,steps.map((stage,i)=>({stage,reused:i<reused})))&&
  state.source===source&&state.proposal===proposal,'恢复顺序与复检记录不符')
 const result={status,source,proposal,reused,fresh:steps.length-reused,ratlines:b.report.ratlines,
  drc:b.report.drc,lines:b.report.lines,vias:b.report.vias,
  recheck:{before:a.hash,after:b.hash,identical:a.hash===b.hash}}
 for(const stage of requiredOutputs(a.report,b.report,reused)){
  const left=readOutput(a,stage),right=readOutput(b,stage)
  const diff={board:compareFilledBoards(left.src,right.src),exports:compareExports(left.files,right.files)}
  if(stage==='poured')Object.assign(result,diff)
  else result.control=diff
 }
 return result
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const args=process.argv.slice(2)
  check(args.length===2,'请传入原复检目录和独立恢复目录')
  console.log(JSON.stringify(compareRecovery(...args),null,2))
 }catch(e){console.error('无法确认两次复检一致。'+String(e.message).slice(0,300));process.exitCode=1}
}
