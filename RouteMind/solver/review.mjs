import {readFileSync} from 'node:fs'
export function snapshot(plan,verified) {
  const c=plan.report.candidates[0],b=c.board
  return {
    config:plan.request?.config,source:b.semanticHash,
    layers:b.stackup.copper.map(l=>l.id),routes:c.routes,metrics:c.metrics,
    tracks:b.tracks??[],vias:b.vias??[],regions:b.regions??[],
    pads:b.components.flatMap(p=>p.pads),
    status:verified?{drc:verified.drc,ratlines:verified.ratlines,groups:verified.protectedGroups,
      gaps:verified.zoneGaps,diskOnly:verified.diskOnly}:null
  }
}
export function reviewPage(cases) {
  if(!cases.length||cases.some(c=>c.source!==cases[0].source))throw Error('只能对比同一输入板')
  const payload=JSON.stringify(cases).replaceAll('<','\\u003c')
  return readFileSync(new URL('./review.html',import.meta.url),'utf8').replace('/*CASES*/',()=>payload)
}
