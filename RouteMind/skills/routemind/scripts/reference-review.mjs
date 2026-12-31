import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {workspace,write} from './agent-host.mjs'
import {replayInner} from './inner-resume.mjs'
import {referenceReport,referencePage} from './reference-view.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
export function runReference(dir,layer,out){
 const trial=replayInner(dir,{includeOutput:true})
 const result=referenceReport(trial,layer)
 if(out){
  const html=referencePage(result)
  const folder=workspace(out)
  write(join(folder,'projection.json'),{metrics:result.metrics,nets:result.rows.map(({path,...q})=>q)})
  write(join(folder,'index.html'),html)
 }
 return result.metrics
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const [root,layer,out,...other]=process.argv.slice(2)
  check(root&&/^\d+$/.test(layer)&&!other.length,'用法  node reference-review.mjs 已复检目录 相邻地铜层ID [新目录]')
  const result=runReference(root,Number(layer),out)
  console.log(JSON.stringify(result,null,2))
  if(out)console.log(resolve(out,'index.html'))
 }catch(e){console.error(e.message);process.exitCode=1}
}
