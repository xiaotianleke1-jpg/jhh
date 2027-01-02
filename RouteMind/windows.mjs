// Build the Windows kit from committed files, with no downloads and no
// worktree data (especially .jhh-output.local, board files and run logs).
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,statSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {bundledSolver,solverDigest} from './solver/bundled.mjs'
import {writeOverview} from './overview.mjs'

const home=dirname(fileURLToPath(import.meta.url))
const sha=(bytes,alg='sha256')=>createHash(alg).update(bytes).digest('hex')
const write=(p,b)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b,{flag:'wx'})}
const execute=(cmd,args,opts={})=>execFileSync(cmd,args,{windowsHide:true,maxBuffer:64*1024*1024,timeout:240000,...opts})
const git=(args,opts)=>execute('git',args,{cwd:dirname(home),...opts})

export function included(name){
 if(!/^([a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(name)||name.includes('..'))return false
 if(['.gitignore','skills/routemind/LICENSE.upstream','solver/UPSTREAM-LICENSE'].includes(name))return true
 if(/^(?:[A-Z0-9-]+\.md|jhh(?:-selection|-draft|-constraints|-runtime|-resume|-diff)?\.cmd|overview\.(?:mjs|html)|windows\.mjs)$/.test(name))return true
 if(/^evidence\/[a-zA-Z0-9_-]+\.json$/.test(name))return true
 return /^(?:skills\/routemind\/(?:scripts\/)?|solver\/|tests\/|examples\/)[\w-][\w.-]*\.(?:go|txt|html|md|mjs|json)$/.test(name)
}
export function snapshot(commit){
 assert.match(commit,/^[a-f0-9]{40}$/)
 const paths=git(['ls-tree','-r','-z',commit,'--','RouteMind']).toString().split('\0').filter(Boolean).map(line=>{
  const m=/^100644 blob ([a-f0-9]{40})\tRouteMind\/(.+)$/.exec(line)
  assert.ok(m&&included(m[2]),'Review unexpected archive member '+line)
  return {oid:m[1],name:m[2]}
 })
 assert.ok(paths.length&&new Set(paths.map(p=>p.name.toLowerCase())).size===paths.length)
 const stream=git(['cat-file','--batch'],{input:paths.map(x=>x.oid+'\n').join('')})
 const files=new Map()
 let at=0
 for(const {oid,name} of paths){
  const end=stream.indexOf(10,at),header=stream.toString('ascii',at,end)
  const size=Number(header.split(' ')[2])
  assert.ok(Number.isSafeInteger(size)&&size>0&&header===oid+' blob '+size)
  const data=stream.subarray(end+1,end+1+size)
  assert.equal(sha(Buffer.concat([Buffer.from('blob '+size+'\0'),data]),'sha1'),oid)
  at=end+size+2
  assert.equal(stream[at-1],10)
  assert.ok(!data.includes(0),'Binary file '+name)
  files.set(name,name.endsWith('.cmd')?Buffer.from(data.toString().replace(/\r?\n/g,'\r\n')):data)
 }
 assert.equal(at,stream.length)
 for(const name of ['skills/routemind/LICENSE.upstream','solver/UPSTREAM-LICENSE','skills/routemind/SKILL.md',
  'jhh.cmd','jhh-selection.cmd','jhh-resume.cmd','jhh-diff.cmd','RESUME.md','INNER-DIFF.md','overview.html'])assert.ok(files.has(name),name)
 return files
}
function index(dir,base=''){
 const files=[]
 for(const e of readdirSync(join(dir,base),{withFileTypes:true})){
  const name=base+e.name
  if(e.isDirectory())files.push(...index(dir,name+'/'))
  else{
   assert.ok(e.isFile(),name)
   files.push({name,sha256:sha(readFileSync(join(dir,name)))})
  }
 }
 return files.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
}
export function build(exe,packages,replay){
 assert.ok(process.platform==='win32'&&process.arch==='x64','Use Windows x64 with x64 Node.js')
 assert.ok(bundledSolver(exe),'This solver does not match the verified build')
 const commit=git(['rev-parse','HEAD']).toString().trim(),label='jhh-windows-x64-'+commit.slice(0,10)
 assert.equal(git(['status','--porcelain','--','RouteMind']).length,0,'Commit the source first')
 const files=snapshot(commit)
 for(const dir of [packages,replay])assert.ok(statSync(dir).isDirectory())
 const archive=join(packages,label+'.zip'),installed=join(packages,label)
 for(const path of [archive,installed,archive+'.sha256'])assert.ok(!existsSync(path),'Already exists '+path)
 const stage=mkdtempSync(join(replay,'windows-build-')),root=join(stage,label),sandbox=join(stage,'demo-work')
 mkdirSync(root);mkdirSync(sandbox)
 for(const [name,data] of files)write(join(root,name),data)
 const binary=join(root,'solver','jhhsolver.exe')
 write(binary,readFileSync(exe))
 assert.equal(sha(readFileSync(binary)),solverDigest)
 const env={...process.env,TMP:sandbox,TEMP:sandbox}
 execute(process.execPath,['examples/acceptance.mjs'],{cwd:root,env})
 const checks=readdirSync(sandbox).filter(n=>/^jhh-[a-zA-Z0-9]+$/.test(n)&&existsSync(join(sandbox,n,'checks.json')))
 assert.equal(checks.length,1)
 const report=join(sandbox,checks[0])
 assert.deepEqual(JSON.parse(readFileSync(join(report,'checks.json'),'utf8')).map(t=>t.id),['repair','window','cross','assist','blocked'])
 execute(process.execPath,['examples/demo.mjs'],{cwd:root,env})
 const demos=readdirSync(sandbox).filter(n=>/^routemind-[a-zA-Z0-9]+$/.test(n))
 assert.equal(demos.length,1)
 execute(process.execPath,['solver/demo.mjs',binary,'demo'],{cwd:root,env})
 execute(process.execPath,['examples/ten-results.mjs','--html','demo/ten-review.html'],{cwd:root,env})
 execute(process.execPath,['examples/ten-calibration.mjs','--html','demo/ten-calibration.html'],{cwd:root,env})
 execute(process.execPath,['examples/ten-return.mjs','--html','demo/ten-return.html'],{cwd:root,env})
 execute(process.execPath,['examples/ten-power.mjs','--html','demo/ten-power.html'],{cwd:root,env})
 execute(process.execPath,['examples/ten-ddr.mjs','--html','demo/ten-ddr.html'],{cwd:root,env})
 execute(process.execPath,['examples/ten-kelvin.mjs','--html','demo/ten-kelvin.html'],{cwd:root,env})
 execute(process.execPath,['examples/ten-comparison.mjs','--html','demo/ten-joint.html'],{cwd:root,env})
 write(join(root,'demo','acceptance.html'),readFileSync(join(report,'index.html')))
 write(join(root,'demo','memory.html'),readFileSync(join(report,'memory.html')))
 for(const name of ['pair.html','repair.html'])write(join(root,'demo',name),readFileSync(join(sandbox,demos[0],name)))
 for(const name of readdirSync(join(root,'demo'))){
  const page=readFileSync(join(root,'demo',name),'utf8')
  assert.ok(/^[\w-]+\.html$/.test(name)&&!page.includes(stage)&&!/(?:file:\/\/\/|[CD]:[\\/]+Users[\\/])/i.test(page),name)
 }
 write(join(root,'.jhh-output.local'),'./runs\r\n')
 write(join(root,'runs','.gitignore'),'*\n')
 const links=writeOverview(join(root,'index.html'),commit)
 const manifest={commit,platform:'windows-x64',solverDigest,files:index(root)}
 write(join(root,'manifest.json'),JSON.stringify(manifest,null,2)+'\n')
 const zip='Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:JHH_STAGE,$env:JHH_ARCHIVE,[IO.Compression.CompressionLevel]::Optimal,$true); [IO.Compression.ZipFile]::ExtractToDirectory($env:JHH_ARCHIVE,$env:JHH_PACKAGES)'
 execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; "+zip],
  {env:{...process.env,JHH_STAGE:root,JHH_ARCHIVE:archive,JHH_PACKAGES:packages}})
 assert.equal(realpathSync(installed),installed)
 assert.deepEqual(index(installed),index(root),'Extracted tree differs from assembled files')
 const digest=sha(readFileSync(archive))
 write(archive+'.sha256',digest+'  '+basename(archive)+'\r\n')
 console.log(JSON.stringify({commit,installed,archive,stage,digest,links,members:manifest.files.length+1}))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2)
 assert.equal(args.length,3,'node windows.mjs <verified jhhsolver.exe> <packages folder> <temporary build folder>')
 build(...args.map(x=>realpathSync(x)))
}
