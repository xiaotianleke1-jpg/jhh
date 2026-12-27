// Recompute every candidate and re-run the real verification logic. Only the
// native CLI I/O is replayed. Requires local recordings, never published.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readdirSync,readFileSync} from 'node:fs';
import {join,basename,dirname} from 'node:path';
import {runAgent} from '../skills/routemind/scripts/agent.mjs';
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs';
import {copySchematic} from '../skills/routemind/scripts/schematic-source.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';

const [lab,out]=process.argv.slice(2);
assert.ok(lab&&out,'node tests/draft-foc.mjs <private lab> <new local folder>');
mkdirSync(out);
write(join(out,'.gitignore'),'*\n');
const cases=[
 ['chip',['jhh-chip-rotation','jhh-fanout','jhh-all-pairs/step-01'],false,'clear'],
 ['series',['jhh-place-check24'],true,'scope'],
 ['signals',['jhh-width-auto'],false,'review'],
 ['ground',['jhh-stitch-final'],true,'scope'],
 ['pin',['jhh-bad-pin'],false,'review'],
 ['clear',['jhh-supply-corridor'],false,'clear']
];
for(const [id,sequence,connectOnly,kind] of cases){
 const orig=join(lab,sequence[0],id==='clear'?'poured':'source');
 const dir=join(out,id),original=project(orig);
 let builds=0;
 const stage=folder=>{
  const i=Number(basename(dirname(folder)).split('-')[1])-1;
  assert.ok(sequence[i],id+' unexpected round');
  return join(lab,sequence[i]);
 };
 function inspect(folder,meta,src,_nets,_run,cam,sch){
  const tag=basename(folder);
  assert.ok(cam&&['source','placed','poured'].includes(tag));
  const file=id==='clear'?orig:join(stage(folder),tag);
  const p=project(file);
  assert.equal(sha(src),p.b.digest,id+' '+tag+' board changed');
  assert.ok(meta===p.meta&&sch.digest===p.schematic.digest);
  mkdirSync(folder);
  mkdirSync(join(folder,'pcb'));
  write(join(folder,'Review.eprj3'),meta);
  write(join(folder,'pcb','PCB.epcb2'),src);
  copySchematic(folder,sch);
  const data={};
  for(const f of readdirSync(file))if(/^host-\w+\.json$/.test(f))data[f.slice(5,-5)]=json(join(file,f));
  return {data};
 }
 function rebuild(folder,meta,src,_run,sch){
  const file=stage(folder),record=json(join(file,'recheck.json'));
  assert.equal(sha(src),record.candidate,id+' candidate changed');
  const p=project(join(file,'rebuild'));
  // A native save updates profile metadata in the disposable rebuild folder.
  assert.ok(original.meta===meta&&p.b.uuid===original.b.uuid&&sch.digest===p.schematic.digest);
  mkdirSync(folder);builds++;
  return {saved:p.src,raw:json(join(file,'rebuild','repour.json'))};
 }
 const {report:r}=runAgent(orig,{out:dir,draft:true,inspect,rebuild,connectOnly});
 original.unchanged();
 assert.equal(r.status,'HOLD');assert.equal(r.stop.kind,kind);
 assert.equal(r.steps.length,builds);
 assert.deepEqual(JSON.parse(JSON.stringify(r)),json(join(dir,'report.json')));
 assert.ok(readFileSync(join(dir,'index.html'),'utf8').includes(original.b.digest));
 if(['pin','clear'].includes(id)){
  assert.equal(builds,0);assert.equal(r.last,undefined);
  assert.ok(!['selected.json','poured','rebuild'].some(f=>existsSync(join(dir,'step-01',f))));
  if(id==='pin')assert.equal(r.start.schematic.pinErrors,1);
  else assert.equal(r.start.drills.edges,0);
 }else{
  assert.equal(builds,sequence.length);
  for(const [i,s] of r.steps.entries()){
   const recorded=join(lab,sequence[i]),dest=join(dir,s.folder);
   assert.ok(s.source===(i?r.steps[i-1].hash:original.b.digest)&&s.hash===project(join(recorded,'poured')).b.digest);
   for(const f of ['selected.json','recheck.json'])assert.deepEqual(json(join(recorded,f)),json(join(dest,f)));
   assert.ok(s.pages.every(p=>existsSync(join(dest,p.file))));
   assert.equal(s.schematic.pins,711);assert.equal(s.repoured,49);
   assert.equal(s.diskOnly,1);assert.equal(s.format.info,1);
  }
  assert.equal(project(join(dir,r.last)).b.digest,r.steps.at(-1).hash);
 }
 if(id==='chip'){
  assert.deepEqual(r.steps.map(s=>s.after.edges),[7,2,0]);
  assert.deepEqual(r.steps.map(s=>s.after.contacts),[27,22,20]);
  assert.deepEqual(r.steps[0].changes,[]);
  assert.equal(r.steps[2].sections.length,2);
  assert.ok(r.steps[2].sections.every(t=>t.mil[1]>=t.mil[0]));
  assert.deepEqual(r.steps[2].supplyPaths.map(t=>[t.count,...t.stats.map(g=>g.loss)]),[[30,0,0],[30,0,0]]);
  assert.ok(r.steps[2].supplyPaths.every(t=>t.pairs.every(p=>p.count===465&&p.decreased===0&&p.increased===20)));
 }
 if(id==='series')assert.deepEqual([r.steps[0].parts.length,r.steps[0].changes.length],[6,12]);
 if(id==='signals')assert.equal(r.steps[0].format.error,16);
 console.log(id,r.stop.kind,builds,r.steps.map(s=>s.changes.length).join('/'));
}
