import test from 'node:test'
import assert from 'node:assert/strict'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {startProgress,receipt,steps,captures,isPour,titles} from '../skills/routemind/scripts/inner-progress.mjs'
import {innerTicket} from '../skills/routemind/scripts/inner-bank.mjs'
import {parseRecovery,progressInfo,recordedSteps,recoverInner,replayInner} from '../skills/routemind/scripts/inner-resume.mjs'
import {compareTrials,diffOptions} from '../skills/routemind/scripts/inner-diff.mjs'
import {resumeDialog} from '../skills/routemind/scripts/inner-resume-dialog.mjs'
import {included} from '../windows.mjs'
import {dashboard} from '../skills/routemind/scripts/agent.mjs'

const save=(path,v)=>writeFileSync(path,typeof v==='string'?v:JSON.stringify(v))
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const value=(step,k)=>({ok:true,value:{step,k}})

test('the actual report distinguishes cached, new, offline and failed stages without labelling an attempt as complete',()=>{
 const trial={type:'route-inner-bank'}
 const status='HOLD'
 assert.doesNotMatch(dashboard({status,trial}),/id="recovery"|STAGE_CSS|<!--RECOVERY-->/)
 for(let i=1;i<=5;i++){
  const resume={verified:true,remainingAtStart:5-i,reused:i}
  const v=dashboard({status,trial,resume})
  assert.equal((v.match(/class="cached"/g)??[]).length,i)
  assert.equal((v.match(/class="fresh"/g)??[]).length,5-i)
  assert.equal(v.includes('未启动嘉立创'),i===5)
  for(const name of titles)assert.ok(v.includes(name))
  for(const bad of [{failed:true},{trial:null},{status:'OK'},{resume:{...resume,verified:false}},{resume:{...resume,remainingAtStart:9}}]){
   const page=dashboard({status,trial,resume,...bad})
   assert.match(page,/恢复未完成/)
   assert.doesNotMatch(page,/五步已复核|class="(?:cached|fresh)"/)
  }
 }
})
function example(t,count=5){
 const base=realpathSync(tmpdir())
 const dir=realpathSync(mkdtempSync(join(base,'jhh-resume-')))
 t.after(()=>{
  const resolved=realpathSync(dir)
  assert.equal(dirname(resolved),base)
  assert.match(basename(resolved),/^jhh-resume-[a-zA-Z0-9]+$/)
  rmSync(resolved,{recursive:true})
 })
 const root=join(dir,'测试 副本')
 mkdirSync(root)
 const meta='{"format":"folder"}'
 const plan={type:'route-inner-bank',status:'HOLD',source:sha('source'),hash:sha('trial'),sheets:sha('pages'),group:'A/0',avoid:[]}
 const request=innerTicket(plan)
 const put=(key,v)=>save(join(root,key),v)
 put('selected.json',request)
 let complete
 for(const [i,tag] of steps.slice(0,count).entries()){
  const folder=join(root,tag)
  mkdirSync(join(folder,'pcb'),{recursive:true});mkdirSync(join(folder,'sch'))
  save(join(folder,'Review.eprj3'),meta)
  save(join(folder,'pcb','PCB.epcb2'),tag)
  const data=isPour(tag)?value(i,'repour'):Object.fromEntries(captures.map(k=>[k,value(i,k)]))
  if(isPour(tag))save(join(folder,'repour.json'),data)
  else for(const [k,v] of Object.entries(data))save(join(folder,'host-'+k+'.json'),v)
  if(!i)complete=startProgress(put,request,plan,meta,tag,data)
  else complete(tag,tag,data)
 }
 return {dir,root,put,plan,request}
}

test('local path comparison never finishes a partial run, trusts an unverified plan or creates partial output',t=>{
 const a=example(t,2),b=example(t),out=join(b.dir,'新对照')
 for(const v of [a,b])assert.throws(()=>replayInner(v.root),/五步记录完整/)
 const args=[a.root,b.root,'--out',out]
 assert.throws(()=>compareTrials(args),/五步记录完整/)
 assert.deepEqual(diffOptions(args),{roots:[a.root,b.root],out})
 assert.equal(existsSync(out),false)
 for(const input of [[a.root,a.root],[a.root,join(b.root,'selected.json')],[a.root,b.root,'--finish'],
  [a.root,b.root,'--out',b.dir],[a.root,b.root,'--out',join(a.root,'source','output')],
  [a.root,b.root,'--out',join(b.root,'output')],args.concat('--repour')])assert.throws(()=>diffOptions(input))
 b.put('report.json',{failed:true})
 assert.throws(()=>replayInner(b.root),/明确失败/)
 assert.equal(existsSync(out),false)
})

test('every interruption point keeps the last consecutive receipt and ignores unfinished folders',t=>{
 for(let count=1;count<=5;count++){
  const {root,put}=example(t,count)
  const v=progressInfo(join(root,'selected.json'))
  assert.equal(v.unfinished,false)
  assert.deepEqual(v.saved,steps.slice(0,count))
  assert.deepEqual(v.remaining,steps.slice(count))
  assert.equal(v.next,titles[count]??null)
  assert.equal(v.hasResult,false)
  if(count===5)continue
  const pending=steps[count]
  mkdirSync(join(root,pending))
  put(pending+'/'+(isPour(pending)?'repour':'host-net')+'.json','{')
  assert.deepEqual(progressInfo(root),{...v,unfinished:true})
 }
 assert.throws(()=>recordedSteps([]))
 assert.throws(()=>recordedSteps(steps.map(()=>({exists:true,complete:false}))),/原板/)
})
test('a new capture cannot be stitched across a gap or an explicitly failed report',t=>{
 const {root,put}=example(t,2)
 mkdirSync(join(root,'rebuild'))
 assert.throws(()=>progressInfo(root),/中间缺失/)
 put('report.json',{failed:true})
 assert.throws(()=>progressInfo(root),/明确失败/)
 assert.throws(()=>progressInfo(root,dirname(root)),/共用对照/)
})
test('reject a changed project, request, receipt, reordered session or modified native evidence before replay',t=>{
 const changes=[
  ['source/Review.eprj3',{}],
  ['source/pcb/PCB.epcb2','unrelated board'],
  ['reference/pcb/PCB.epcb2','unrelated copy'],
  ['selected.json',v=>({...v,avoid:[[1,2,3,4]]})],
  ['selected.json',v=>({...v,action:'route-blank'})],
  ['selected.json',v=>({...v,acknowledgeTiming:false})],
  ['inner-checkpoint.json',v=>({...v,key:{...v.key,candidate:sha('new')}})],
  ['control/inner-complete.json',v=>({...v,previous:sha('fake')})],
  ['source/host-cam.json',value(4,'cam')],
  ['reference/host-drc.json',value(0,'drc')],
  ['rebuild/repour.json',value(1,'repour')],
  ['poured/host-net.json',{ok:false}]
 ]
 const {root,put}=example(t)
 for(const [path,change] of changes){
  const old=readFileSync(join(root,path),'utf8')
  put(path,typeof change==='function'?change(JSON.parse(old)):change)
  assert.throws(()=>progressInfo(root),path)
  put(path,old)
 }
 const p=read(join(root,'source','host-lines.json'))
 assert.equal(p.value.step,0)
 assert.equal(progressInfo(root).saved.length,5)
 assert.throws(()=>receipt({},'poured','',{}),/顺序/)
})
test('missing proof or consent cannot create output, issue a host call, or reuse a completed session for writing',t=>{
 const {root,dir}=example(t,3)
 const out=join(dir,'next')
 let calls=0
 const run=()=>{calls++;assert.fail('unexpected host call')}
 for(const opts of [{},{finish:true},{finish:true,repour:true},{input:root,repour:true},{finish:true,input:root}])
  assert.throws(()=>recoverInner(root,{out,run,...opts}),/仍需采集/)
 const full=example(t)
 assert.throws(()=>recoverInner(full.root,{out,run,finish:true,repour:true,input:root}),/离线复算/)
 assert.throws(()=>recoverInner(full.root,{out:join(full.root,'old'),run}),/原记录/)
 assert.throws(()=>recoverInner(full.root,{out:dir,run}),/不存在/)
 assert.throws(()=>recoverInner(root,{out,run,finish:true,repour:true,input:join(root,'source')}))
 assert.equal(calls,0)
 assert.equal(existsSync(out),false)
})
test('the CLI defaults to status, rejects flag collisions and asks for original input on continuation',()=>{
 assert.deepEqual(parseRecovery(['old']),{path:'old',mode:'--status',opts:{}})
 assert.deepEqual(parseRecovery(['old','--finish','--input','x','--repour','--out','save']).opts,{finish:true,input:'x',repour:true,out:'save'})
 for(const args of [[],['--finish'],['x','--unknown'],['x','--finish'],['x','--finish','--repour'],
  ['x','--restore','--finish'],['x','--out','y'],['x','--restore','--repour'],['x','--input'],
  ['x','--status','--input','y'],['x','--restore','--out','x','--out','y'],['x','--finish','--input','--repour']])
  assert.throws(()=>parseRecovery(args))
})
test('the launcher pauses for a decision and can cancel at both pickers without touching a project',()=>{
 for(const count of [1,2,3,4,5])for(const cancel of ['selection','consent','input',null]){
  const flow=[]
  const ui={
   browse(input){flow.push(input?'input':'selection');return flow.at(-1)===cancel?'':input?'original':'old'},
   status(old){assert.equal(old,'old');return {source:'1'.repeat(64),group:'A/0',saved:steps.slice(0,count),remaining:steps.slice(count),next:titles[count]}},
   ask(message){flow.push('consent');assert.ok(message.includes(count<5?titles[count]:'离线重算'));return cancel!=='consent'},
   recover(old,opts){
    flow.push('recover')
    assert.equal(old,'old')
    const {log,...actual}=opts
    assert.deepEqual(actual,count<5?{finish:true,repour:true,input:'original'}:{})
    return {dir:'fresh'}
   },
   open(path){flow.push('open');assert.equal(path,join('fresh','index.html'))}
  }
  resumeDialog('',ui)
  const expected=['selection','consent',...(count===5?[]:['input']),'recover','open']
  assert.deepEqual(flow,expected.includes(cancel)?expected.slice(0,expected.indexOf(cancel)+1):expected)
 }
 assert.ok(included('jhh-resume.cmd'))
 assert.ok(!included('jhh-other.cmd'))
})
