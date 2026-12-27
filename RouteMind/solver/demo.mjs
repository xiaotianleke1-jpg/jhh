// Reproduce the two synthetic examples without opening an EDA project.
import {join} from 'node:path'
import {writeFileSync,mkdirSync} from 'node:fs'
import {sample} from './sample.mjs'
import {solve} from './run.mjs'
import {reviewPage,snapshot} from './review.mjs'
const [exe,dest]=process.argv.slice(2)
if(!exe||!dest)throw Error('node demo.mjs <jhhsolver> <new-folder>')
mkdirSync(dest)
for(const count of [4,6]){
 const job=sample(count),report=solve(exe,job)
 if(report.status!=='pass')throw Error(report.reason)
 const html=reviewPage([snapshot({report})])
 const name=join(dest,count+'-layers.html')
 writeFileSync(name,html,{flag:'wx'})
 console.log(name)
}
