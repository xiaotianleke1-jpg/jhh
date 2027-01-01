// Compare two completed local trials, not two untrusted report summaries.
// Only the optional local page contains geometry. Never run a host action.
import {existsSync,readFileSync,realpathSync,statSync} from 'node:fs'
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual as eq} from 'node:util'
import {sha} from './copper.mjs'
import {workspace,write} from './agent-host.mjs'
import {replayInner} from './inner-resume.mjs'
import {innerLengths} from './inner-length.mjs'
import {describeDifference} from './inner-paths.mjs'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const same=(p,q)=>p[0]===q[0]&&p[1]===q[1]
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)

// Keep endpoints shared by both paths on either side of the changed
// section. Return inclusive segment numbers, starting at one.
export function changedSection(a,b){
 for(const p of [a,b])check(Array.isArray(p)&&p.length>=2&&p.every(valid),'路径顶点缺失')
 check(same(a[0],b[0])&&same(a.at(-1),b.at(-1)),'补线端点不同')
 const n=Math.min(a.length,b.length)
 let start=1,end=1
 while(start<n&&same(a[start],b[start]))start++
 if(start===a.length&&start===b.length)return null
 while(start+end<n&&same(a.at(-end-1),b.at(-end-1)))end++
 return [[start,a.length-end],[start,b.length-end]]
}

// Keep the exact source bytes but release the parsed board and the
// manufacturing captures before replaying the second trial.
export function routeFrame({board,report:v,root,meta}){
 check(v.type!=='route-inner-pair','对比双通道原记录与恢复记录请使用 inner-compare.mjs')
 const chart=innerLengths(v)
 check(v.type==='route-inner-bank'&&board.digest===v.source&&v.ratlines.at(-1)===0&&
  v.ratlines[0]===v.jobs.length&&v.vias===0,'输入板图或补线复检结果异常')
 const fixed=new Set(v.partial?.retained.map(t=>t.net)??[])
 const original=new Map()
 for(const t of board.shapes){
  if(t.type==='LINE'&&t.layer===v.layer&&!t.via&&fixed.has(t.net))original.set(t.index,t.net)
 }
 check(new Set(original.values()).size===fixed.size,'缺少保留原线的内层记录')
 const jobs=new Map(v.jobs.map(t=>[t.net,t]))
 for(const row of chart.groups.flatMap(g=>g.items)){
  if(row.retained)continue
  const t=jobs.get(row.net)
  check(t.path.length===t.added.length+1&&t.path.length>1&&t.path.every(valid),'复检段数与路径不一致')
  row.routeKey=sha(JSON.stringify(t.path))
  row.segments=t.added.length
 }
 const {source,hash,group,layer,widthMil,toleranceMil,from,to,sheets,avoid}=v
 const count=v.jobs.length
 const identity={meta:sha(meta),sheets,group,from,to,layer,widthMil,toleranceMil,
  timing:(v.groups??[v]).map(g=>g.timing)}
 const reopened={ratlines:v.ratlines.at(-1),drc:v.drc.at(-1),formatErrors:v.formatErrors}
 return {root,identity,chart,jobs,rows:board.rows,original,avoid,brief:{source,candidate:hash,count,group,layer,reopened}}
}

function compareInputs(a,b,summary){
 check(eq(a.identity,b.identity),'工程、内存分组、内层或推算依据不同，无法比较')
 // When a formerly retained net is routed in the other trial, only
 // that net's original straight segments on the checked inner layer
 // may differ. Compare everything else, in order, including pour data,
 // other retained nets, original fanouts, vias, IDs and line endings.
 const rest=(v,names)=>{
  const skip=new Set(names)
  return v.rows.filter((_,i)=>!skip.has(v.original.get(i)))
 }
 const left=rest(a,summary.newlyRouted),right=rest(b,summary.nowRetained)
 check(left.length===right.length&&left.every((s,i)=>s===right[i]),'除缺线差异外，原板还有其他变化，不能归为线路改道')
 const pins=t=>[t.source,t.dest,t.via,t.viaDiameter,t.padDiameter,t.beforeMil,t.fanout,t.fork,t.path[0],t.path.at(-1)]
 for(const [net,x] of a.jobs){
  const y=b.jobs.get(net)
  if(y)check(eq(pins(x),pins(y)),'同名网络的焊盘、扇出或过孔不同 '+net)
 }
}

export function compareFrames(a,b){
 const summary=describeDifference(a,b,v=>v.brief)
 compareInputs(a,b,summary)
 for(const item of summary.changed){
  const x=a.jobs.get(item.net).path,y=b.jobs.get(item.net).path
  item.section=changedSection(x,y)
  check(item.section,'不同路径缺少可定位的变化')
  // Compare by ordinal only when the whole changed run is a rigid
  // translation of its internal vertices. Never pair unequal lists.
  const [[first,last]]=item.section
  if(x.length===y.length&&last>first){
   const moved=x.slice(first,last).map(([u,v],i)=>[y[i+first][0]-u,y[i+first][1]-v])
   const [dx,dy]=moved[0]
   if(moved.every(([u,v])=>Math.abs(u-dx)<1e-8&&Math.abs(v-dy)<1e-8)){
    item.shift={vertices:moved.length,dxMil:+dx.toFixed(8),dyMil:+dy.toFixed(8)}
   }
  }
 }
 return summary
}

export function diffPage(a,b,summary){
 const paths=[]
 for(const [key,job] of a.jobs){
  const other=b.jobs.get(key)
  if(other)paths.push([key,job.path,other.path,[job.lengthMil,other.lengthMil]])
 }
 const payload=JSON.stringify({summary,paths,avoid:[a.avoid,b.avoid]})
  .replace(/[<>&\u2028\u2029]/g,ch=>'\\u'+ch.charCodeAt(0).toString(16).padStart(4,'0'))
 return readFileSync(new URL('inner-diff.html',import.meta.url),'utf8').replace('/*INPUT*/',()=>payload)
}

export function diffOptions(args){
 const [first,second,flag,out]=args
 check([first,second].every(p=>p&&!p.startsWith('-'))&&
  (args.length===2||args.length===4&&flag==='--out'&&out&&!out.startsWith('-')),
  '请指定两份补线复检目录，可选 --out 新目录')
 const roots=[first,second].map(p=>realpathSync(p))
 check(roots.every(p=>statSync(p).isDirectory()),'请输入完整复检目录，不要传入单个文件')
 check(roots[0]!==roots[1],'请选择两份不同的复检目录')
 if(out){
  check(!existsSync(out),'输出目录已存在，请换用新目录')
  const parent=realpathSync(dirname(resolve(out)))
  for(const root of roots){
   const d=relative(root,parent)
   check(isAbsolute(d)||d==='..'||d.startsWith('..'+sep),'新目录应位于两份输入目录之外')
  }
 }
 return {roots,out}
}

export function compareTrials(args){
 const {roots,out}=diffOptions(args)
 for(const [i,root] of roots.entries()){
  const label=i?'第二份':'第一份'
  check(existsSync(join(root,'recheck.json')),label+'缺少 recheck.json。需要五步记录完整的补线结果，预览或拦截记录无法比较')
  check(existsSync(join(root,'selected.json')),label+'缺少 selected.json。请保留原始请求和完整采集目录')
 }
 const load=p=>routeFrame(replayInner(p))
 const a=load(roots[0]),b=load(roots[1])
 const summary=compareFrames(a,b)
 if(out){
  const html=diffPage(a,b,summary)
  const folder=workspace(out)
  write(join(folder,'summary.json'),summary)
  write(join(folder,'index.html'),html)
 }
 return summary
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(compareTrials(process.argv.slice(2)),null,2))}
 catch(e){console.error('无法比较两份试布。'+String(e.message).slice(0,280));process.exitCode=1}
}
