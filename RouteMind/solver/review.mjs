import {readFileSync} from 'node:fs'
export function snapshot(plan,verified) {
  const c=plan.report.candidates[0],b=c.board
  const jobs=plan.request?.routes??[]
  const kept=jobs.flatMap(j=>(j.preserved??[]).map(t=>{
    const [layer,a,z,w]=t.shape
    return layer==='via'?{net:j.net,via:true,at:a,diameter:z,drill:w,locked:t.locked}:
      {net:j.net,layer,points:[a,z],width:w,locked:t.locked}
  }))
  const pads=plan.review?.b.features.filter(f=>f.kind==='PAD'&&jobs.some(j=>j.net===f.net))
    .map(p=>({center:p.center,width:p.right-p.left,height:p.high-p.low,layer:p.layer,net:p.net,label:p.label}))
  return {
    config:plan.request?.config,source:b.semanticHash,
    layers:b.stackup.copper.map(l=>l.id),routes:c.routes,metrics:c.metrics,
    tracks:b.tracks??[],vias:b.vias??[],regions:b.regions??[],
    pads:pads??b.components.flatMap(p=>p.pads),kept,
    cuts:jobs.flatMap(j=>(j.cuts??[]).map((r,i)=>({id:r.demandId,net:j.net,index:i+1,
      from:r.from.at,to:r.to.at,layer:r.layer,width:r.width,islands:j.islands}))),
    viaPairs:jobs.filter(j=>j.ports?.length===2&&j.ports.every(p=>p.kind==='via')).map(j=>j.net),
    status:verified?{drc:verified.drc,ratlines:verified.ratlines,groups:verified.protectedGroups,
      gaps:verified.zoneGaps,diskOnly:verified.diskOnly}:null
  }
}
export function reviewPage(cases) {
  if(!cases.length||cases.some(c=>c.source!==cases[0].source))throw Error('只能对比同一输入板')
  const payload=JSON.stringify(cases).replaceAll('<','\\u003c')
  return readFileSync(new URL('./review.html',import.meta.url),'utf8').replace('/*CASES*/',()=>payload)
}
