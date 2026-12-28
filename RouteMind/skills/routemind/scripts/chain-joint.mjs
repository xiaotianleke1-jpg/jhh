// Pair the pad-to-pad links and carry signed length imbalance through the
// whole chain. The shorter leg can make up the difference in a later window.
import {apart,chainLinks} from './chain-search.mjs'
import {spineLinks,atPitch} from './spine.mjs'
import {overlap} from './pairs.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const round=v=>+v.toFixed(6)
function smooth(a,b){
 const x=a.at(-1),y=b[0]
 return (x.b[0]-x.a[0])*(y.b[0]-y.a[0])+(x.b[1]-x.a[1])*(y.b[1]-y.a[1])>1e-6
}
function rankLink(t){
 const p=t.path
 const pts=[]
 for(const f of [.25,.5,.75]){
  let left=f*t.length
  for(let i=1;i<p.length;i++){
   const a=p[i-1],b=p[i],dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy)
   if(left<=d){pts.push([a[0]+dx*(left/d),a[1]+dy*(left/d)]);break}
   left-=d
  }
 }
 return {...t,pts}
}
function coupled(a,b,pitch){
 let val=0
 for(let i=0;i<3;i++)val+=Math.abs(Math.hypot(a.pts[i][0]-b.pts[i][0],a.pts[i][1]-b.pts[i][1])-pitch)
 return val
}
function bestInBin(m,t,size){
 const k=Math.round(t.delta*2)
 let bin=m.get(k)
 if(!bin){bin=[];m.set(k,bin)}
 if(bin.length===size&&bin.at(-1).score<=t.score)return
 let j=bin.length
 while(j>0&&bin[j-1].score>t.score)j--
 bin.splice(j,0,t)
 if(bin.length>size)bin.pop()
}

function combine(first,last,rule,parallel){
 const pitch=rule.width+rule.gap
 const bins=new Map()
 for(const a of first)for(const b of last){
  if(!apart(a.links,b.links,pitch))continue
  const delta=a.length-b.length
  let score=a.score+b.score+.34*coupled(a,b,pitch)
  if(parallel){
   const common=overlap(a.links,b.links,{minGapMil:rule.gap,maxGapMil:rule.width+rule.gap})
   score+=2.5*(a.length+b.length-2*common)
  }
  bestInBin(bins,{a,b,delta,score},4)
 }
 return [...bins.values()].flat().sort((a,b)=>a.score-b.score)
}

function windows(all,rule,occupied,parallel){
 const clear=t=>!occupied.length||apart(t.links,occupied,rule.width+rule.track)
 const [left,right]=all.map(ss=>ss.map(s=>s.filter(clear)))
 return left.map((choices,j)=>combine(choices,right[j],rule,parallel))
}

export function linkBank(env,group){
 return group.legs.map(({pads})=>pads.slice(1).map((to,i)=>chainLinks(env,pads[i],to).map(rankLink)))
}
export function solveChain(all,rule,occupied=[],parallel=false){
 return stitch(windows(all,rule,occupied,parallel),rule)
}
function direction(row){
 const code=t=>{
  const {a,b}=t.links.at(-1)
  return Math.sign(b[0]-a[0])*3+Math.sign(b[1]-a[1])
 }
 return code(row.a)*10+code(row.b)
}
function stitch(stages,rule,turns=false){
 if(stages.some(s=>!s.length))return {stages:stages.map(s=>s.length),options:[]}
 const pitch=rule.width+rule.gap
 let beam=[{steps:[],score:0,delta:0}]
 for(const [i,stage] of stages.entries()){
  const last=i===stages.length-1,bins=new Map()
  for(const prefix of beam)for(const row of stage){
   const delta=prefix.delta+row.delta
   if(last&&Math.abs(delta)+.000002>rule.limit)continue
   const score=prefix.score+row.score+(last?Math.abs(delta)*12:0)
   const key=turns&&!last?direction(row):0
   if(!bins.has(key))bins.set(key,new Map())
   const costs=bins.get(key)
   const bin=costs.get(Math.round(delta*2))
   if(bin?.length===4&&bin.at(-1).score<=score)continue
   const prev=prefix.steps.at(-1)
   if(prev&&(!smooth(prev.a.links,row.a.links)||!smooth(prev.b.links,row.b.links)))continue
   if(prefix.steps.some(p=>!apart(p.a.links,row.b.links,pitch)||!apart(p.b.links,row.a.links,pitch)))continue
   bestInBin(costs,{steps:prefix.steps.concat(row),score,delta},4)
  }
  beam=[...bins.values()].flatMap(m=>[...m.values()].flat()).sort((a,b)=>a.score-b.score)
  if(turns&&beam.length>2400)beam.length=2400
  if(!beam.length)break
 }
 const options=beam.map(t=>({
  score:t.score,skew:round(Math.abs(t.delta)),sides:['a','b'].map(key=>{
   const legs=t.steps.map(q=>q[key])
   const path=[legs[0].path[0],...legs.flatMap(l=>l.path.slice(1))]
   return {length:round(legs.reduce((n,l)=>n+l.length,0)),path,links:legs.flatMap(l=>l.links)}
  })
 }))
 return {stages:stages.map(s=>s.length),options}
}

export function compatible(options,conflicts,selection){
 return Array.isArray(selection)&&selection.length===options.length&&selection.every((n,i)=>
  Number.isInteger(n)&&n>=0&&n<options[i].length)&&
  !conflicts.some(([i,a,j,b])=>selection[i]===a&&selection[j]===b)
}

export function chooseBank(options,conflicts,optional=false){
 const order=options.map((_,i)=>i).sort((a,b)=>options[a].length-options[b].length)
 const pick=Array(options.length).fill(-1)
 const blocked=options.map(arr=>arr.map(()=>[]))
 const ranks=options.map(arr=>arr.map((_,i)=>i).sort((i,j)=>arr[i].score-arr[j].score))
 for(const [i,a,j,b] of conflicts){
  blocked[i][a].push([j,b]);blocked[j][b].push([i,a])
 }
 let winner,best=Infinity,visits=0
 function search(k,cost){
  if(cost>=best||++visits>20000)return
  if(k===order.length){winner=pick.slice();best=cost;return}
  const i=order[k]
  for(const n of ranks[i]){
   const next=cost+options[i][n].score-options[i][ranks[i][0]].score
   if(next>=best)break
   if(blocked[i][n].some(([j,b])=>pick[j]===b))continue
   pick[i]=n;search(k+1,next);pick[i]=-1
  }
 }
 search(0,0)
 if(optional&&!winner)return
 check(winner&&compatible(options,conflicts,winner),'单对可布，但组间路径互相冲突')
 return winner
}

// Geometric screen only. The upper gap is one nominal center pitch,
// not an electrical limit. Keep projections on each conductor separate.
export function coverage(sides,rule){
 const range={minGapMil:rule.minGap??rule.gap,maxGapMil:rule.gap+rule.width}
 const lengths=sides.map((s,i)=>overlap(s.links,sides[1-i].links,range))
 const span=sides.reduce((n,s)=>n+s.length,0)
 const common=lengths[0]+lengths[1]
 const share=round(100*common/span)
 return {...range,parallelMil:lengths.map(round),share,unpairedMil:round(span-common)}
}

// Keep the original candidate numbering and comparison preset when a
// solution is possible without the new paired paths.
export function priorChoice(options,conflicts,score){
 const groups=options.map(arr=>arr.filter(t=>!t.spine).map(t=>({score:score(t)})))
 if(groups.some(g=>!g.length))return
 const blocked=conflicts.filter(([i,a,j,b])=>a<groups[i].length&&b<groups[j].length)
 return chooseBank(groups,blocked,true)
}

export function chainChoices(env,bank){
 const {rule}=env
 const options=bank.map(g=>{
  const links=linkBank(env,g)
  const shortlist=solveChain(links,rule).options.slice(0,16)
  const stages=windows(links,rule,[],true)
  const candidates=stitch(stages,rule).options.slice(0,16)
  const together=stages.map((rows,i)=>[...spineLinks(env,g,i),...rows].sort((a,b)=>a.score-b.score))
  const paired=stitch(together,rule,true).options.slice(0,24)
  check(shortlist.length||candidates.length||paired.length,'未找到满足间距和长度差的成对路径 '+g.name)
  const seen=new Set()
  return [...shortlist,...candidates,...paired].filter(t=>{
   const key=JSON.stringify(t.sides.map(s=>s.path))
   if(seen.has(key))return false
   seen.add(key);return true
  }).map(t=>({
   spine:paired.includes(t),pitch:atPitch(t.sides,rule),coverage:coverage(t.sides,rule),skew:t.skew,links:t.sides.flatMap(s=>s.links),
   routes:t.sides.map(({path,length},i)=>{
    const {net,pads}=g.legs[i]
    return {net,pads:pads.map(p=>p.label),path,length,added:length}
   })
  }))
 })
 const conflicts=[]
 for(let i=0;i<options.length;i++)for(let j=0;j<i;j++){
  for(const [a,x] of options[i].entries())for(const [b,y] of options[j].entries()){
   if(!apart(x.links,y.links,rule.width+rule.track))conflicts.push([i,a,j,b])
  }
 }
 const cost=(t,weight)=>t.routes[0].length+t.routes[1].length+2*t.links.length+24*t.skew+weight*t.coverage.unpairedMil
 const ranked=weight=>chooseBank(options.map(arr=>arr.map(t=>({
  score:cost(t,weight)+(weight?1.25*t.pitch.outside:0)
 }))),conflicts)
 const priorSet=priorChoice(options,conflicts,t=>cost(t,2.5))
 const defaultSet=ranked(2.5),shortSet=ranked(0)
 return {options:options.map(arr=>arr.map(({links,...v})=>v)),conflicts,defaultSet,shortSet,priorSet}
}
