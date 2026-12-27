// Compare two independent restorations of the same damaged input. Never
// execute commands from a stored request or consult a known-good board.
import {isDeepStrictEqual as eq} from 'node:util'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {clearancePlan,reroute,clearanceVerify,clearancePage} from './clearance.mjs'
import {memoryCheckpoint} from './memory.mjs'

function capture(folder){
 const keys=['fmt','net','lines','lengths','pads','cam','bus','pair','drc']
 return {...project(folder),data:Object.fromEntries(keys.map(k=>[k,json(join(folder,'host-'+k+'.json'))]))}
}

export function replayClearance(exe,dir){
 const [a,o,t,f]=['source','opened','trial','poured'].map(tag=>capture(join(dir,tag)))
 const rebuilt=project(join(dir,'rebuild'))
 const {src,data,schematic:sch}=a
 if(!sch||[o,t,f,rebuilt].some(x=>x.schematic?.digest!==sch.digest||x.b.uuid!==a.b.uuid)||
    [o,t,f].some(x=>x.meta!==a.meta))throw Error('副本工程或图纸不一致')
 const request=json(join(dir,'selected.json'))
 const plan=clearancePlan(src,data,sch)
 if(plan.cut!==o.src)throw Error('移除范围与实际副本不同')
 const stage=reroute(exe,plan,data,o.data,sch,request)
 if(stage.candidate!==t.src)throw Error('求解路径与试修副本不同')
 memoryCheckpoint(stage,t.data)
 const raw=json(join(dir,'rebuild','repour.json'))
 const {verified:v}=clearanceVerify(plan,stage,o.data,sch,t.data,rebuilt.src,raw,f.src,f.data)
 if(!eq(v,json(join(dir,'recheck.json')))||!eq(v,json(join(dir,'poured','verified.json'))))
  throw Error('保存的结论与实际复核不一致')
 for(const q of [a,o,t,f,rebuilt])q.unchanged()
 return {plan,verified:v}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [exe,file,first,second,...rest]=process.argv.slice(2)
 if(!second||rest.length)throw Error('node clearance-runs.mjs <solver> <new.html> <first> <second>')
 const {plan,verified:a}=replayClearance(exe,first)
 const {verified:b}=replayClearance(exe,second)
 write(file,clearancePage(plan,a,b))
 console.log('HOLD',a.drc,b.drc)
}
