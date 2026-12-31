// Reproduce synthetic examples without opening an EDA project.
import {join} from 'node:path'
import {writeFileSync,mkdirSync} from 'node:fs'
import {sample,gapSample} from './sample.mjs'
import {solve} from './run.mjs'
import {reviewPage,snapshot} from './review.mjs'
const [exe,dest]=process.argv.slice(2)
if(!exe||!dest)throw Error('node demo.mjs <jhhsolver> <new-folder>')
mkdirSync(dest)
for(const count of [4,6,8,10]){
 const job=sample(count),report=solve(exe,job)
 if(report.status!=='pass')throw Error(report.reason)
 const html=reviewPage([snapshot({report})])
 const name=join(dest,count+'-layers.html')
 writeFileSync(name,html,{flag:'wx'})
 console.log(name)
}
const cases=['direct','avoid','extend'].map(mode=>{
 const job=gapSample(mode==='avoid')
 if(mode==='extend')job.request.routing.demands[0].gap.extraMil=16
 const report=solve(exe,job)
 if(report.status!=='pass')throw Error(report.reason)
 const routes=job.request.routing.demands.map(d=>{
  const seed=job.board.tracks.filter(t=>t.net===d.net)
  const [left,right]=seed
  const cuts=[{from:{at:left.points[1]},to:{at:right.points[0]},layer:left.layer,width:d.width,demandId:d.id}]
  const preserved=seed.map(t=>({shape:[t.layer,...t.points,t.width],locked:false}))
  return {net:d.net,cuts,preserved,islands:0}
 })
 // Hide synthetic terminal disks. There are no real pads in this fixture.
 return snapshot({report,request:{routes},review:{b:{features:[]}}})
})
const name=join(dest,'trace-gaps.html')
writeFileSync(name,reviewPage(cases),{flag:'wx'})
console.log(name)
