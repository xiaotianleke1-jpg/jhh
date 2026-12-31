import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {acceptancePage,runCases} from '../examples/acceptance.mjs'
import {challenge,exerciseIds,practice} from '../examples/inner-challenge.mjs'
import {included} from '../windows.mjs'

const script=fileURLToPath(new URL('../examples/acceptance.mjs',import.meta.url))
const run=id=>runCases(id)[0]
test('the portable acceptance guide is self-contained and addresses all five runnable examples',()=>{
 const base=new URL('../',import.meta.url)
 for(const name of ['ACCEPTANCE.md','AGENT-RUN.md','README.md','INNER-DIFF.md','INNER-BOUND.md','SCATTERED.md','skills/routemind/SKILL.md']){
  const page=new URL(name,base)
  assert.ok(included(name))
  const text=readFileSync(page,'utf8')
  for(const [,link] of text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)){
   if(/^https?:/.test(link))continue
   const file=new URL(link,page)
   assert.ok(file.href.startsWith(base.href)&&existsSync(file),name+' refers to '+link)
  }
  if(name==='README.md')assert.match(text,/#嘉立创EDA AI生态热身赛/)
 }
 const root=new URL('../README.md',base)
 if(existsSync(new URL('../.git',base))&&existsSync(root)){
  const text=readFileSync(root,'utf8')
  assert.match(text,/#嘉立创EDA AI生态热身赛/)
  assert.match(text,/目标验收表/)
  for(const name of ['repair','window','cross','assist','blocked'])
   assert.ok(text.includes('node RouteMind/examples/acceptance.mjs '+name+' --check'))
 }
})
test('a fresh set of exercises yields the same measurements and drawing independent of generated IDs',()=>{
 const a=runCases(),b=runCases()
 assert.deepEqual(a,b)
 assert.deepEqual(a.map(t=>t.id),['repair','window','cross','assist','blocked'])
 assert.ok(a.every(t=>/^[0-9a-f]{64}$/.test(t.source)&&t.status!=='READY'))
 assert.equal(a[0].metrics.changed,3)
 assert.deepEqual(a[1].metrics.partsBefore,[2,2,2,2])
 assert.deepEqual(a[1].metrics.partsAfter,[1,1,1,1])
 assert.equal(a[2].after.filter(t=>t.via).length,2)
 assert.deepEqual([...new Set(a[2].after.filter(t=>!t.via&&t.net==='SIG0').map(t=>t.layer))].sort(),[1,2])
})
test('manual clearance changes the route of both conductors, a complete wall yields no fake solution',()=>{
 const assist=run('assist'),blocked=run('blocked')
 for(const net of assist.nets)assert.notDeepEqual(assist.before.filter(t=>t.net===net),assist.after.filter(t=>t.net===net))
 assert.equal(assist.metrics.skewMil,0)
 assert.deepEqual(blocked.before,blocked.after)
 assert.equal(blocked.metrics.candidate,false)
 assert.equal(blocked.after.filter(t=>t.signal>=0).length,0)
})
test('offline exercise HTML is self-contained, escapes embedded data and fits the portable allowlist',()=>{
 const injected='</script><script>alert(0)</script>'
 const html=acceptancePage([{...run('repair'),info:[injected]}])
 assert.ok(!html.includes(injected))
 assert.equal((html.match(/<script>/g)||[]).length,1)
 new Function(html.split('<script>')[1].split('</script>')[0])
 assert.doesNotMatch(html,/fetch\(|src="https?:|file:\/\/|[CD]:[\\/]/i)
 for(const name of ['acceptance.mjs','acceptance.html','inner-challenge.mjs'])assert.ok(included('examples/'+name))
})
test('check-only command runs a named case and rejects unknown inputs',()=>{
 const sample=execFileSync(process.execPath,[script,'window','--check'],{encoding:'utf8',windowsHide:true})
 assert.match(sample,/PASS window/)
 assert.doesNotMatch(sample,/PASS repair|index\.html/)
 for(const args of [['old'],['all','--file'],['cross','--check','--check']]){
  const result=spawnSync(process.execPath,[script,...args],{encoding:'utf8',windowsHide:true})
  assert.equal(result.status,1)
  assert.ok(!result.stdout.includes('PASS'))
 }
})
test('exercise creation refuses unsupported sizes and refuses to write inside the input folder',()=>{
 const dir=fileURLToPath(new URL('../examples/',import.meta.url))
 assert.throws(()=>challenge(dir,dir+'inner-practice',24),/8、16 或 32/)
 assert.throws(()=>challenge(dir,dir+'inner-practice','split12'),/原工程之外/)
 assert.throws(()=>challenge(dir,dir+'inner-practice','split2-blocked'),/原工程之外/)
 assert.throws(()=>challenge(dir,dir+'inner-practice','split3-blocked'),/8、16 或 32/)
 assert.throws(()=>challenge(dir,dir+'inner-practice','split99'),/8、16 或 32/)
 assert.throws(()=>challenge(dir,dir+'inner-practice',32),/原工程之外/)
 assert.throws(()=>challenge(dir,dir,8),/尚不存在/)
})

test('check-all covers distinct inputs only and cannot be confused with an output directory',()=>{
 const dir=new URL('../evidence/',import.meta.url)
 const inputs=readdirSync(dir).filter(f=>/^h610-inner(?:-[\w-]+)?\.json$/.test(f)).map(f=>
  JSON.parse(readFileSync(new URL(f,dir),'utf8')).metrics.source)
 assert.equal(exerciseIds.length,new Set(inputs).size)
 assert.equal(exerciseIds.length,new Set(exerciseIds).size)
 assert.equal(inputs.length-exerciseIds.length,4)
 assert.ok(exerciseIds.includes('pair13')&&!exerciseIds.includes('split28-manual'))
 const real=fileURLToPath(dir)
 for(const args of [['--check-all'],[real,'--check-all'],['--check-all',real,'output'],['--check-all','--check-all']])
  assert.throws(()=>practice(args),/用法/)
 assert.throws(()=>practice(['--check-all',real]),/唯一/)
})
