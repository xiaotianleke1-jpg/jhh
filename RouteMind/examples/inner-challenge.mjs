// Reproduce the missing-connection challenge on the pinned public board.
// Do not retain any geometry or length of the removed tracks in the exercise.
import {resolve,dirname,join,relative,isAbsolute,sep} from 'node:path'
import {realpathSync,statSync,mkdirSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {project,write,workspace,json} from '../skills/routemind/scripts/agent-host.mjs'
import {copySchematic} from '../skills/routemind/scripts/schematic-source.mjs'
import {laneMap} from '../skills/routemind/scripts/lanes.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {subsetSamples} from './inner-series.mjs'
import {scatteredExercises,indicesOf,scatteredNames} from './scattered-samples.mjs'
export {subsetSamples}

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const cases=new Map([[8,['h610-inner',[2]]],[16,['h610-inner-a23',[2,3]]],[32,['h610-inner-a0123',[0,1,2,3]]]])
const named=[...subsetSamples.keys(),...scatteredExercises.keys()].filter(n=>typeof n==='string')
const manifest='3a9b4656676836c4ec5ef8c8b9aa3341c7e787007ba8150b0db7fc0ede490ccf'
export const exerciseIds=Object.freeze([...subsetSamples.keys()].filter(Number.isInteger).concat([...cases.keys()],named))
function prepare(src,map,count){
 const subset=subsetSamples.get(count),across=scatteredExercises.get(count)
 const [record,indices]=across?[across.file,indicesOf(across)]:subset?[subset.file,[0]]:cases.get(count)
 const spec=json(new URL('../evidence/'+record+'.json',import.meta.url))
 check(src.b.digest===spec.original&&sha(src.meta)===manifest&&src.schematic?.digest===spec.metrics.sheets,
  '仅接受指定版本的公开 H610 样板，请检查原始文件和换行符')
 const members=map.lanes.filter(t=>t.channel==='A'&&indices.includes(t.index)).flatMap(t=>t.data)
 const nets=across?scatteredNames(across):subset?subset.numbers.map(n=>members[n]):members
 const number=across?across.numbers.length:subset?subset.numbers.length:count
 if(across)check(spec.variant===count&&spec.removed===across.removed&&spec.metrics.source===across.source&&
  nets.every(n=>members.includes(n))&&(across.blocked?
   spec.metrics.candidate===false&&!spec.paths&&!spec.metrics.hash&&JSON.stringify(spec.metrics.missing)===JSON.stringify(nets):
   spec.metrics.lines===across.added&&spec.metrics.hash===across.candidate&&JSON.stringify(spec.metrics.partial.routed)===JSON.stringify(nets)),'跨组补线练习与验收记录不符')
 if(subset)check(spec.variant===subset.variant&&spec.removed===subset.removed&&
  (subset.blocked?spec.metrics.candidate===false&&!spec.paths&&!spec.metrics.hash&&JSON.stringify(spec.metrics.missing)===JSON.stringify(nets):
   spec.metrics.lines===subset.added&&(!subset.candidate||spec.metrics.hash===subset.candidate)&&
    JSON.stringify(spec.metrics.partial.routed)===JSON.stringify(nets))&&
  nets.every((n,i)=>n==='M_DATA_A'+subset.numbers[i]),'局部补线练习与记录不符')
 const cut=src.b.shapes.filter(t=>t.type==='LINE'&&t.layer===15&&nets.includes(t.net))
 const skip=new Set(cut.map(t=>t.index))
 check(new Set(nets).size===number&&new Set(cut.map(t=>t.net)).size===number&&skip.size===spec.removed&&cut.every(t=>t.value.locked),
  '样板缺线范围不符，未创建副本')
 const text=src.b.rows.filter((_,i)=>!skip.has(i)).join('\n')
 check(sha(text)===spec.metrics.source,'测试输入与验收记录不符，未创建副本')
 return {text,info:{groups:indices.map(i=>'A/'+i),nets:number,removed:skip.size,source:spec.metrics.source,
  ...(subset||across?{missing:nets,blocked:!!(subset?.blocked||across?.blocked)}:{})}}
}

function inputPath(input){
 const file=realpathSync(input)
 check(statSync(file).isDirectory()||file.toLowerCase().endsWith('.eprj3'),'请使用公开样板的目录或 .eprj3')
 return file
}

// Reconstruct one input at a time and discard the board text immediately.
// Auto and manual variants which share a source are a single exercise.
export function checkInputs(input){
 const src=project(inputPath(input)),map=laneMap(src.src)
 const records=exerciseIds.map(id=>{
  const {info}=prepare(src,map,id)
  return {id,...info}
 })
 check(new Set(records.map(t=>t.source)).size===records.length,'多个练习使用了相同的缺线输入')
 src.unchanged()
 return records
}

export function challenge(input,out,count=32){
 check(exerciseIds.includes(count)&&input&&out,'请提供公开样板路径、新输出目录和案例（1 至 8、16 或 32，另有 '+named.join('、')+'）')
 const file=inputPath(input)
 const parent=statSync(file).isDirectory()?file:dirname(file)
 const base=realpathSync(dirname(resolve(out))),diff=relative(parent,base)
 check(diff==='..'||diff.startsWith('..'+sep)||isAbsolute(diff),'输出目录必须在原工程之外')
 check(!existsSync(out),'请使用尚不存在的输出目录')
 const src=project(file),{text,info}=prepare(src,laneMap(src.src),count)
 src.unchanged()
 const folder=workspace(out),pcb=join(folder,'pcb')
 mkdirSync(pcb)
 write(join(folder,'Review.eprj3'),src.meta)
 write(join(pcb,'PCB.epcb2'),text)
 copySchematic(folder,src.schematic)
 const p=project(folder)
 check(p.b.digest===info.source&&p.schematic.digest===src.schematic.digest&&
  p.b.inventory.VIA===src.b.inventory.VIA&&src.b.inventory.LINE-p.b.inventory.LINE===info.removed,
  '缺线副本复读失败')
 src.unchanged()
 return {path:join(folder,'Review.eprj3'),...info}
}

export function practice(args){
  if(args.includes('--check-all')){
   check(args.length===2&&args[0]==='--check-all'&&args[1]&&!args[1].startsWith('-'),
    '用法为 node examples/inner-challenge.mjs --check-all 样板目录')
   const records=checkInputs(args[1])
   for(const t of records)console.log('PASS',t.id,t.nets+' 条缺线，移除 '+t.removed+' 段，输入 '+t.source)
   console.log('已核对 '+records.length+' 份不同的练习输入，其中 '+records.filter(t=>t.blocked).length+
    ' 份预期拦截。未创建副本，未启动嘉立创，未执行布线。')
   return
  }
  const [input,out,n='32',...rest]=args
  check(!rest.length&&(/^([1-8]|16|32)$/.test(n)||named.includes(n)),
   '用法为 node examples/inner-challenge.mjs 样板目录 新目录 [1至8|16|32|'+named.join('|')+']')
  const v=challenge(input,out,named.includes(n)?n:Number(n))
  console.log('缺线练习已生成',v.path)
  console.log(v.groups.join(' + '),'保留全部过孔，移除',v.removed,'个内层线段。预期出现',v.nets,'条飞线。')
  console.log('输入 SHA-256',v.source)
  if(v.missing)console.log('缺线',v.missing.join('、'),'，同组其他走线保持不变。')
  console.log(v.blocked?'预期因长度超限而拦截。请在 jhh 检查报告中查看原因。':'尚未启动 EDA。请在 jhh 中打开这份练习副本，检查布线预览。')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{practice(process.argv.slice(2))}
 catch(e){console.error(e.message);process.exitCode=1}
}
