// Self-contained board explorer. A joint preview has one authorization,
// while a reopened board and the offline metrics have no write controls.
import {readFileSync} from 'node:fs'
import {innerPage,innerPairTicket} from './inner-bank.mjs'
import {innerLengths} from './inner-length.mjs'
import {combinedWidth} from './reference-layer.mjs'

export function pairPrint(value){
 return readFileSync(new URL('inner-pair.html',import.meta.url),'utf8')
  .replace('/*DATA*/',()=>JSON.stringify(value).replaceAll('<','\\u003c'))
}
export function pairPresentation(v){
 const verified=!!v.isolatedSha256
 const channels=v.banks.map((bank,i)=>{
  const m=innerLengths(bank),byName=new Map(bank.jobs.map(t=>[t.net,t]))
  return {channel:bank.group[0],layer:bank.layer,widthMil:bank.widthMil,tracks:bank.lines,viaPads:bank.viaPads?.length??0,
   forks:bank.forks?.length??0,tails:bank.tails?.length??0,gaps:bank.gaps,toleranceMil:m.toleranceMil,
   spreadMil:m.spreadMil,maxDeviationMil:m.maxDeviationMil,
   groups:m.groups.map(g=>({group:g.group,targetMil:g.targetMil,spreadMil:g.spreadMil,
    items:g.items.map(t=>{
     const j=byName.get(t.net)
     return {id:Number(t.net.slice('M_DATA_A'.length)),layer:j.layer??bank.layer,tracks:j.added.length,deltaMil:t.deltaMil}
    })})),
   url:'inner-'+(i+1)+(verified?'-checked':'')+'.html'}
 })
 return {mode:verified?'verified':'preview',status:'HOLD',channels,spacing:v.spacing,source:v.source,
  routed:{nets:128,tracks:v.lines},hash:v.isolatedSha256??v.hash,
  ...(v.banks.some(t=>t.reference?.strategy==='full-width')?{coverage:{...combinedWidth(v.banks),
   refresh:v.banks.flatMap(t=>t.reference.refresh?.terminals??[]).filter(t=>t.measure==='full')}}:{}),
  ...(verified?{ratlines:v.ratlines,drc:v.drc,vias:v.viasBefore,files:v.files,formatErrors:v.formatErrors,
   unchanged:v.unchanged,reference:!!v.banks[0].reference}:{ticket:innerPairTicket(v)})}
}
export function pairPages(v,blocks,page,order){
 const view=pairPresentation(v),done=view.mode==='verified'
 view.order=order
 view.decisions=blocks.flatMap(t=>t.decision?[t.decision]:[])
 const shared=done?Object.fromEntries(['ratlines','drc','formatErrors','netsChecked','unchanged','files','routeChanged',
  'controlChanged','stale','isolatedSha256'].map(k=>[k,v[k]])):{}
 for(const [i,t] of view.channels.entries()){
  const bank={...v.banks[i],...shared,joint:true}
  page(t.url,'逐段核对 '+t.channel+' 通道及长度',innerPage(bank,blocks[i].context,blocks[i].review))
 }
 page(done?'inner-checked.html':'inner-bank.html',done?'双通道复检与 128 条线长':'双通道预览及联合请求',pairPrint(view))
}
