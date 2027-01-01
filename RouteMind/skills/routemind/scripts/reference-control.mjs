// The input may carry pre-existing fill at a via, e.g. after removing a
// duplicate drill. Compare every interval on a second, independently
// repoured open control and the final board. Neither supplies a new target.
// Only matching reductions at the same ends of both paths can be attributed
// to refreshing the fill. A changed interior or a new gap always stops.
import {isDeepStrictEqual as same} from 'node:util'
import {originalTracks} from './reference-guide.mjs'
import {preparePlane,projectionSummary} from './reference-layer.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}

function terminalChanges(initial,native){
 if(same(initial,native))return []
 const rows=t=>t.ranges.filter(r=>!r.terminal)
 check(initial.lengthMil===native.lengthMil&&initial.interiorMil===native.interiorMil&&
  initial.longestInteriorMil===native.longestInteriorMil&&same(rows(initial),rows(native)),
  '重铺后中途覆盖范围改变')
 const ends=t=>t.ranges.filter(r=>r.terminal)
 const a=ends(initial),b=ends(native)
 check(a.length===b.length&&a.length>0&&a.length<=2&&native.confirmedMil>=initial.confirmedMil&&
  native.terminalMil<=initial.terminalMil,'重铺后端点覆盖减少或端点数量变化')
 const changes=[]
 for(const [i,x] of a.entries()){
  const y=b[i]
  if(same(x,y))continue
  const start=x.startMil===0&&y.startMil===0
  check(!x.whole&&!y.whole&&(start||x.endMil===initial.lengthMil&&y.endMil===native.lengthMil)&&
    x.startMil<=y.startMil&&x.endMil>=y.endMil&&x.spanMil>y.spanMil&&y.spanMil>0,
    '重铺后端点范围或方向不符')
  changes.push({end:start?'start':'end',from:x.spanMil,to:y.spanMil})
 }
 check(changes.length>0&&Math.abs(changes.reduce((n,c)=>n+c.from-c.to,0)-
  (initial.terminalMil-native.terminalMil))<=.000002,'端点差量无法核对')
 return changes
}

export function witnessedTerminals(before,after,controlBefore,controlAfter,finalBefore,finalAfter){
 check(same(controlBefore,finalBefore)&&same(controlAfter,finalAfter),
  '参考铜在独立重铺对照与候选之间存在差异')
 const left=terminalChanges(before,controlBefore),right=terminalChanges(after,controlAfter)
 check(same(left,right),'端点变化无法由未布线重铺对照复现')
 return left
}
const summary=rows=>({center:projectionSummary(rows,'center'),full:projectionSummary(rows,'full')})
export function recheckCoverage(banks,source,control,final){
 const layer=banks[0].reference.layer
 const pictures=[source,control,final].map(s=>preparePlane(s,banks[0].layer,layer))
 return banks.map(bank=>{
  const r=bank.reference
  check(r.strategy==='full-width'&&r.layer===layer&&!r.refresh,'缺少原始逐层投影记录')
  const paths=[originalTracks(bank.jobs,r.steps,bank.widthMil,true),bank.jobs]
  const compare=({ink,area})=>paths.map(list=>list.map(t=>({
   net:t.net,center:ink.trace(t.path,0),full:area.trace(t.path,bank.widthMil)
  })))
  const [[initial,planned],[a,b],[c,d]]=pictures.map(compare)
  check(same(summary(initial),r.before)&&same(summary(planned),r.after),'原始参考铜投影与预览不一致')
  const terminals=[]
  for(const [i,row] of initial.entries())for(const key of ['center','full']){
   const changed=witnessedTerminals(...[initial,planned,a,b,c,d].map(set=>set[i][key]))
   for(const item of changed)terminals.push({net:row.net,measure:key,...item})
  }
  const before=summary(c),after=summary(d)
  const refresh={terminals,...(terminals.length?{preview:{before:r.before,after:r.after}}:{})}
  return {...bank,reference:{...r,before,after,refresh}}
 })
}
