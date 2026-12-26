import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {example,simulated,request} from '../examples/terminal-fixture.mjs';
import {runAgent,dashboard} from '../skills/routemind/scripts/agent.mjs';
import {project,inspectCopy,repourCopy,json} from '../skills/routemind/scripts/agent-host.mjs';
import {suggestTerminals} from '../skills/routemind/scripts/terminals.mjs';

function fixture(t){
 const root=mkdtempSync(join(process.cwd(),'agent-lab-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const dir=join(root,'pcb'),board=join(dir,'小板.epcb2'),manifest=join(root,'sample.eprj3'),out=join(root,'result');
 mkdirSync(dir);
 const meta=JSON.stringify({name:'sample',format:'folder'});
 writeFileSync(manifest,meta);
 const safe=JSON.stringify({type:'RULE',id:JSON.stringify(['RULE','SAFE','base'])})+'||'+JSON.stringify({ruleState:'DEFAULT',
  ruleContext:{unit:'mil',isForAll:'ALL',safeSpacing:[{isOpen:true,content:[[4]]}]}})+'|';
 const src=example([safe]).replace('"spacMin":4','"spacMin":4,"spacDef":4');
 writeFileSync(board,src);
 function inspect(path,_,s){
  mkdirSync(path);return {data:simulated(s,s===src)};
 }
 return {root,dir,board,manifest,out,src,meta,inspect};
}
test('project selection refuses ambiguity, changes and output reuse',t=>{
 const {root,dir,board,manifest,src,out,inspect}=fixture(t);
 assert.equal(project(root).src,src);assert.equal(project(manifest).src,src);
 writeFileSync(join(dir,'other.epcb2'),src);
 assert.throws(()=>project(manifest),/选择/);
 const p=project(board);
 const {report}=runAgent(board,{out,inspect});
 assert.equal(readFileSync(join(out,'.gitignore'),'utf8'),'*\n');
 assert.equal(report.counts.OPEN,1);assert.equal(report.mode,'inspect');
 assert.equal(report.trial,undefined);assert.ok(!existsSync(join(out,'trial')));
 assert.throws(()=>runAgent(board,{out,inspect}),/EEXIST/);
 writeFileSync(board,src+'\n');assert.throws(p.unchanged,/变化/);
});
test('plan from native rules, perform exact trial and recheck without edits to original',t=>{
 const {manifest,board,out,src,inspect}=fixture(t);
 const {report:r}=runAgent(manifest,{out,inspect,trial:true});
 assert.deepEqual(r.trial.items,['SIG']);assert.equal(r.trial.ratlines,0);
 assert.equal(r.ratlines,1);assert.equal(r.status,'HOLD');assert.equal(readFileSync(board,'utf8'),src);
 assert.equal(json(join(out,'selected.json')).jobs[0].clearanceMil,4);
 assert.equal(json(join(out,'report.json')).trial.hash,r.trial.hash);
 assert.ok(existsSync(join(out,'terminals.html')));
 assert.ok(!dashboard({...r,name:'</script><script>alert(1)'}).includes('</script><script>'));
});
test('no implicit overrides or unsafe guesses on an unknown rule',t=>{
 const {src}=fixture(t);
 const missing=example();
 const blocked=suggestTerminals(missing,simulated(missing));
 assert.equal(blocked.request,undefined);assert.equal(blocked.blocked.length,1);
 const bad=src.replace('"spacDef":4','"spacDef":-4');
 assert.equal(suggestTerminals(bad,simulated(bad)).preview,undefined);
});
test('a stale or invalid request cannot produce a verified candidate',t=>{
 const {manifest,out,src,inspect}=fixture(t);
 assert.throws(()=>runAgent(manifest,{out,inspect,request:request(src+' ')}),/指纹/);
 assert.ok(!existsSync(out));
 const req=request(src);req.jobs[0].widthMil=8;
 assert.throws(()=>runAgent(manifest,{out,inspect,request:req}),/端点/);
 assert.ok(!json(join(out,'report.json')).trial);
 assert.ok(!existsSync(join(out,'recheck.json')));
});
test('recheck rejects reused original evidence, keeps findings visible',t=>{
 const {manifest,out,src,inspect}=fixture(t);
 assert.throws(()=>runAgent(manifest,{out,request:request(src),inspect:(p,m)=>inspect(p,m,src)}));
 assert.equal(json(join(out,'report.json')).notes.at(-1).title.includes('未通过'),true);
});
test('close only the created offline session, even after failure',t=>{
 const {root,meta,src}=fixture(t);
 for(const mode of ['ok','changed','gui','error','missing']){
  const path=join(root,mode),d=simulated(src),s={sessionId:'sid',status:'alive',path:join(path,'Review.eprj3'),
   mode:'OFFLINE',origin:'cli',headless:mode!=='gui'};
  let active=false,closed=false;
  const run=(_,args)=>{
   const ok=value=>JSON.stringify({ok:true,value});
   if(args[0]==='open'){
    assert.deepEqual(args.slice(1),['--headless','--mode','offline','--path',s.path]);
    active=true;return ok({sessionId:'sid'});
   }
   if(args[1]==='list')return ok(active?[s]:[]);
   if(args[1]==='close'){assert.deepEqual(args.slice(2),['--session','sid','--destroy']);closed=true;return ok(true)}
   if(args[0]==='format')return JSON.stringify(d.fmt);
   const script=args[4];
   if(script.endsWith('native-activate.js.txt')){
    if(mode==='changed')s.sessionId='other';
    if(mode==='error')throw Error('unavailable');
    return ok(d.drc.value.target);
   }
   if(script.endsWith('native-cam.js.txt'))throw Error('no cam');
   if(mode==='missing'&&script.endsWith('native-pads.js.txt'))throw Error('no pads');
   const key=['net','pads','drc','lines','lengths'][['legacy-net','native-pads','native-check','native-lines','native-pair-lengths']
    .findIndex(n=>script.endsWith(n+'.js.txt'))];
   assert.ok(key);return JSON.stringify(d[key]);
  };
  const call=()=>inspectCopy(path,meta,src,undefined,run);
  if(mode==='ok'||mode==='missing'){
   const result=call();assert.equal(result.missing.cam,'no cam');assert.ok(result.data.drc);
   if(mode==='missing')assert.equal(result.missing.pads,'no pads');
  }else assert.throws(call);
  assert.equal(closed,['ok','error','missing'].includes(mode));
 }
});
test('repour requires trial mode and a verified candidate',t=>{
 const {manifest,out,inspect}=fixture(t);
 assert.throws(()=>runAgent(manifest,{out,inspect,repour:true}),/同时/);
 assert.ok(!existsSync(out));
 const {report}=runAgent(manifest,{out,inspect,trial:true,repour:true,rebuild:()=>assert.fail('missing plots')});
 assert.equal(report.trial.ratlines,0);
 assert.equal(report.notes.at(-1).title,'已跳过重铺');
});
test('repour refuses the wrong tab, partial pours, remaining ratlines and failed disk writes',t=>{
 const {root,src,meta}=fixture(t);
 for(const mode of ['wrong','partial','open','save','stale','changed','ok']){
  const path=join(root,'pour-'+mode),d=simulated(src,false);
  const target=d.drc.value.target,before=d.drc.value.before;
  const s={sessionId:'s',status:'alive',origin:'cli',headless:true,mode:'OFFLINE',path:join(path,'Review.eprj3')};
  let active=false,saved=false,closed=false;
  const run=(_,args)=>{
   const ok=value=>JSON.stringify({ok:true,value});
   if(args[0]==='open'){active=true;return ok({sessionId:'s'})}
   if(args[1]==='list')return ok(active?[s]:[]);
   if(args[1]==='close'){closed=true;return ok(true)}
   assert.equal(args[2],'s');
   if(args[4].endsWith('native-activate.js.txt'))return ok(target);
   const request=JSON.parse(args[6]);
   assert.deepEqual(request,{action:'repour-copy',confirmCopy:true,uuid:target.uuid,tab:target.tabId,project:target.parentProjectUuid});
   if(args[4].endsWith('native-check.js.txt')){
    if(mode==='changed')s.origin='user';
    return ok({target:mode==='wrong'?{...target,tabId:'else'}:target,action:'repour-copy',before,
     after:mode==='open'?simulated(src).drc.value.before:before,pours:{outlines:2,rebuilt:mode==='partial'?1:2}});
   }
   assert.ok(args[4].endsWith('native-save-copy.js.txt'));saved=true;
   if(mode==='ok')writeFileSync(join(path,'pcb','PCB.epcb2'),src+'\n');
   return ok(mode!=='save');
  };
  const call=()=>repourCopy(path,meta,src,run);
  if(mode==='ok')assert.equal(call().saved,src+'\n');else assert.throws(call);
  assert.equal(saved,['save','stale','ok'].includes(mode));assert.equal(closed,mode!=='changed');
 }
});
