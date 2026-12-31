import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {sample} from './sample.mjs'

export function invoke(exe,job) {
  const input=JSON.stringify(job)
  if (Buffer.byteLength(input)>16*1024*1024) throw Error('单次任务超过 16 MiB')
  const r=spawnSync(resolve(exe),[],{input,windowsHide:true,encoding:'utf8',timeout:100000,maxBuffer:32*1024*1024})
  if (r.error) throw r.error
  if (![0,1].includes(r.status)||!r.stdout) throw Error('求解器异常退出 '+r.status)
  const result=JSON.parse(r.stdout)
  if (!['pass','incomplete','fail'].includes(result.status) || (result.status==='fail') !== (r.status===1))
    throw Error('求解器状态与退出码不符')
  return result
}

export function solve(exe,job) {
  if (Object.hasOwn(job,'candidate')) throw Error('求解输入中不能包含已有候选')
  const report=invoke(exe,job)
  if (report.status!=='pass') return report
  if (!report.checked||report.checked!==report.candidates?.length||report.states>job.request.maxStates)
    throw Error('未核实的结果或超出搜索预算')
  for (const candidate of report.candidates) {
    const check=invoke(exe,{...job,candidate})
    if(!same(check,{status:'pass',checked:1})) throw Error('独立回读失败 '+check.reason)
  }
  return report
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [exe,source,output]=process.argv.slice(2)
  if (!exe||!source||!output) throw Error('node run.mjs <solver> <4|6|8|10|job.json> <new-report.json>')
  const job=['4','6','8','10'].includes(source)?sample(Number(source)):JSON.parse(readFileSync(source,'utf8').replace(/^\uFEFF/,''))
  const report=solve(exe,job)
  writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'})
  console.log(report.status,report.reason,report.candidates?.[0]?.metrics??'')
  if(report.status!=='pass')process.exitCode=1
}
