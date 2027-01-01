// A receipt is emitted only after the board and all host data for this
// stage have been written. A directory by itself is never proof of a step.
import {sha} from './copper.mjs'

export const steps=['source','control','reference','rebuild','poured']
export const titles=['读取原板副本','对照组重铺','重开对照组','试布副本重铺','重开试布副本']
export const captures=['bus','cam','drc','fmt','lengths','lines','net','pads','pair']
export const isPour=tag=>tag==='control'||tag==='rebuild'
const hash=v=>sha(JSON.stringify(v))
const check=(v,m)=>{if(!v)throw Error(m)}

export function planKey(request,proposal,meta){
 return {version:1,source:request.sha256,sheets:request.sheets,meta:sha(meta),
  request:hash(request),candidate:proposal.hash,plan:hash(proposal)}
}
export function receipt(key,tag,board,evidence,previous){
 const i=steps.indexOf(tag)
 check(i>=0&&(i===0?!previous:previous?.stage===steps[i-1]),'恢复记录顺序不符')
 const digest=item=>{
  check(item?.ok===true,'无法保存缺失的原生检查记录 '+tag)
  return hash(item)
 }
 const data=isPour(tag)?digest(evidence):captures.map(k=>digest(evidence[k]))
 return {stage:tag,previous:hash(previous??key),board:sha(board),data}
}
export function startProgress(save,request,proposal,meta,src,first){
 const key=planKey(request,proposal,meta)
 let previous=receipt(key,'source',src,first)
 save('inner-checkpoint.json',{key,first:previous})
 return (tag,board,evidence)=>{
  const next=receipt(key,tag,board,evidence,previous)
  save(tag+'/inner-complete.json',next)
  previous=next
 }
}

// Shared by the offline guide and the actual recovery report. Labels are
// fixed strings. A failed or incomplete replay must never show a done stage.
export const progressCss=`
.resume-flow{list-style:none;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));padding:0;margin:12px 0;gap:6px}
.resume-flow li{display:grid;gap:4px;padding:9px 11px;border-top:3px solid #879ca8;border-radius:3px;background:#edf2f5;color:#234456;font-size:14px}
.resume-flow li.fresh{border-color:#0c8870;background:#e1f6ed;color:#075645}
.resume-flow li span{font-size:13px;font-weight:600;letter-spacing:.02em}
@media(max-width:810px){.resume-flow{grid-template-columns:1fr}.resume-flow li{grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:7px 11px;border-top:0;border-left:3px solid #879ca8}}
`
export function progressList(reused){
 check(Number.isInteger(reused)&&reused>0&&reused<=steps.length,'保存步数无效')
 return '<ol class="resume-flow" aria-label="五步采集记录">'+titles.map((title,i)=>
  '<li class="'+(i<reused?'cached':'fresh')+'"><span>0'+(i+1)+' · '+(i<reused?'读取记录':'重新采集')+'</span>'+title+'</li>').join('')+'</ol>'
}
export function progressPanel({resume,failed,trial,status}){
 if(!resume)return ''
 if(failed||!resume.verified||status!=='HOLD'||!['route-inner-bank','route-inner-pair'].includes(trial?.type)||resume.remainingAtStart!==steps.length-resume.reused)
  return '<section id="recovery"><h2>恢复未完成</h2><p>请保留上次记录，核对下方异常提示。</p></section>'
 const n=resume.reused
 const message=n===steps.length?'已用完整记录离线复算，未启动嘉立创。':
  '读取前 '+n+' 步记录，另外 '+(steps.length-n)+' 步在新副本中完成。'
 return '<section id="recovery"><h2>关机后恢复 · 五步已复核</h2><p>'+message+'仍需人工复核工程结果。</p>'+
  progressList(n)+'<small>逐步记录见本目录的 recovery.json，原工程和上次记录均保留。</small></section>'
}
