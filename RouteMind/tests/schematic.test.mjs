import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {board,line} from '../examples/fixtures.mjs';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {copySchematic} from '../skills/routemind/scripts/schematic-source.mjs';
import {schematicCheck,channelPlan,checkLink,schematicPage,pinReview} from '../skills/routemind/scripts/schematic.mjs';
import {runAgent} from '../skills/routemind/scripts/agent.mjs';
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|\n';
function fixture(t){
 const dir=mkdtempSync(join(process.cwd(),'jhh-sheets-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const folder=join(dir,'sch','Demo'),path=join(folder,'P1.esch2');
 mkdirSync(folder,{recursive:true});mkdirSync(join(dir,'pcb'));
 const meta=JSON.stringify({format:'folder'});
 writeFileSync(join(dir,'Review.eprj3'),meta);
 const config=row('DOCHEAD','s',{uuid:'sch',docType:'SCH'})+row('META','meta',{board:'board'});
 writeFileSync(join(folder,'Demo.ecfg'),config);
 const page=row('DOCHEAD','p',{uuid:'page',docType:'SCH_PAGE'})+row('META','meta',{schematic:'sch',title:'P1'})+
  row('COMPONENT','chip',{})+row('ATTR','ref',{key:'Designator',value:'U1',parentId:'chip'})+
  row('ATTR','uid',{key:'Unique ID',value:'u',parentId:'chip'});
 writeFileSync(path,page);
 const fields={Device:'part',Designator:'U1',Footprint:'fp'};
 const src=row('DOCHEAD','f',{docType:'FOOTPRINT',uuid:'fp'})+row('PAD','pad',{layerId:1,num:'1',centerX:0,centerY:0,
  defaultPad:{padType:'RECT',width:8,height:6}})+board([line('trace','SIG',0,0,30,0),row('META','meta',{board:'board'})])+
  row('COMPONENT','chip',{x:0,y:0,angle:0,layerId:1,locked:false,attrs:{'Unique ID':'u','Channel ID':'$A'}})+
  Object.entries(fields).map(([key,value])=>row('ATTR',key,{parentId:'chip',key,value})).join('')+
  row('PAD_NET',JSON.stringify(['PAD_NET','chip','1','pad']),{padNet:'SIG'});
 writeFileSync(join(dir,'pcb','Board.epcb2'),src);
 const {schematic:sch,unchanged}=project(dir);
 const netlist=channel=>({version:'2.0.0',projectId:'project',components:{u:{props:{...fields,'Unique ID':'u','Channel ID':channel},
   pinInfoMap:{1:{name:'clock',number:'1',net:'SIG'}}}},designRule:{},netClass:{},equalLengthNetGroup:{},differentialPair:{},differentialPairGroups:{}});
 const target={documentType:3,uuid:'fixture',parentProjectUuid:'project',tabId:'t'};
 const ok=value=>({ok:true,value});
 const error={errorType:'Netlist Error',errorObjType:'Netlist Error',ruleName:'Import Changes',explanation:{param:{}}};
 const details=[{name:'Netlist Error',count:1,list:[{count:1,list:[error]}]}];
 const data={pair:ok({pageUuid:'page',pageCount:1,pages:[{uuid:'page',parent:'sch'}],project:'project',pcbUuid:'fixture',
  schematic:netlist('$B'),pcb:netlist('$A'),target}),net:ok({target,netlist:netlist('$A')}),
  drc:ok({target,action:'inspect',before:{passed:false,active:'active',ratlines:[],details}})};
 return {dir,folder,path,page,config,src,sch,data,unchanged};
}
test('sheet exclusion annotations require both explicit flags and do not erase components',t=>{
 const {dir,path,page}=fixture(t);
 const attr=(id,key,value)=>row('ATTR',id,{parentId:'chip',key,value});
 const a=attr('convert','Convert to PCB','no'),b=attr('bom','Add into BOM','no');
 const base={ref:'U1',uid:'u'};
 for(const flags of [a,b,a+b+attr('conflict','Convert to PCB','yes'),a+b+b]){
  writeFileSync(path,page+flags);
  assert.deepEqual(project(dir).schematic.pages[0].parts,[base]);
 }
 writeFileSync(path,page+a+b);
 assert.deepEqual(project(dir).schematic.pages[0].parts,[{...base,excluded:true}]);
});
test('choose by board id across regular and simulation folders, stop on ambiguous or stale binding',t=>{
 const {dir,sch,src,config,unchanged}=fixture(t);
 const extra=join(dir,'sch','A'),sim=join(dir,'sch','B');
 mkdirSync(extra);mkdirSync(sim);
 const path=join(extra,'drawing.ecfg'),simPath=join(sim,'simulation.ecfg');
 const other=config.replace('"sch"','"other"').replace(':"board"',':"second"');
 writeFileSync(path,other);
 writeFileSync(join(extra,'P1.esch2'),'not selected');
 writeFileSync(simPath,config.replace('"SCH"','"SIMULATION_SCH"'));
 writeFileSync(join(sim,'Simulide.esch2'),'not a PCB schematic');
 const selected=join(dir,'pcb','Board.epcb2');
 assert.deepEqual(project(selected).schematic,sch);unchanged();
 const dst=join(dir,'copy');
 copySchematic(dst,project(selected).schematic);
 assert.ok(!existsSync(join(dst,'sch','A'))&&!existsSync(join(dst,'sch','B')));
 writeFileSync(path,config.replace('"sch"','"other"'));
 assert.throws(unchanged,/同一块板/);
 writeFileSync(path,config.replace(':"board"',':"second"'));
 assert.throws(()=>project(selected),/标识重复/);
 writeFileSync(path,other);
 writeFileSync(simPath,config.replace('"SCH"','"SIMULATION_SCH"')+config);
 assert.throws(()=>project(selected),/图纸类型/);
 writeFileSync(selected,src.replace(':"board"',':""'));
 assert.throws(()=>project(selected),/未绑定/);
});
test('pin review separates missing geometry from net mismatches without approving a pad',t=>{
 const {data}=fixture(t);
 data.pads={ok:true,value:{target:data.net.value.target,components:[{id:'chip',ref:'U1',uid:'u',pads:[
  {id:'chippad',parent:'chip',num:'1',layer:2,x:12,y:30,net:'SIG'}]}]}};
 const rows=[{label:'U1.1',ok:false,points:[],schematic:'SIG',pcb:'SIG'},
  {label:'U1.2',ok:false,points:[],schematic:'D',pcb:'SIG'},
  {label:'U1.3',ok:false,points:[],pcb:''},
  {label:'U1.4',ok:false,points:[{}],schematic:'D',pcb:'D'}];
 const scan={project:'project',rows};
 const view=pinReview(scan,data);
 assert.deepEqual(view.counts,{net:1,missing:1,model:1,copper:1,native:1});
 assert.equal(view.rows[0].ok,false);assert.equal(rows[0].native,undefined);
 assert.deepEqual(view.rows[0].native[0].xy,[12,30]);
 data.pads.value.target={...data.net.value.target,tabId:'wrong'};
 assert.equal(pinReview(scan,data).counts.native,0);
});
test('a full schematic copy preserves bytes and rejects stale or unrelated pages',t=>{
 const {dir,folder,path,page,config,sch,unchanged}=fixture(t);
 const target=join(dir,'copy');copySchematic(target,sch);
 assert.equal(readFileSync(join(target,'sch','Demo','P1.esch2'),'utf8'),page);
 writeFileSync(path,page+'\n');assert.throws(unchanged,/变化/);
 writeFileSync(path,page.replace('"sch"','"other"'));assert.throws(()=>project(dir),/图页/);
 writeFileSync(path,page);writeFileSync(join(folder,'P2.esch2'),page);assert.throws(()=>project(dir),/重复/);
 writeFileSync(join(folder,'Demo.ecfg'),config.replace(':"board"',':"other"'));assert.throws(()=>project(dir),/同一块板/);
});
test('只兼容完全相同的非空旧版重复 UID，拒绝冲突和重复位号',t=>{
 const {dir,path,page}=fixture(t);
 const extra=(key,value)=>writeFileSync(path,page+row('ATTR','extra',{key,value,parentId:'chip'}));
 extra('Unique ID','u');
 assert.deepEqual(project(dir).schematic.pages[0].parts,[{uid:'u',ref:'U1'}]);
 extra('Unique ID','v');assert.throws(()=>project(dir),/重复/);
 extra('Designator','U1');assert.throws(()=>project(dir),/重复/);
});
test('排除明确删除的空页，未删除的图纸仍需在原生页清单中',t=>{
 const {dir,folder,src,data}=fixture(t);
 const title=join(folder,'P2.esch2');
 const page=row('DOCHEAD','unused',{uuid:'old',docType:'SCH_PAGE'})+row('META','meta',{schematic:'sch',title:'P2'});
 writeFileSync(title,page);
 assert.throws(()=>schematicCheck(src,data,project(dir).schematic),/图页/);
 writeFileSync(title,page+row('DELETE_DOC','DELETE_DOC',{isDelete:true}));
 assert.equal(schematicCheck(src,data,project(dir).schematic).summary.pages,1);
});
test('only a verified identity correction is proposed, never a pin rewrite',t=>{
 const {src,sch,data}=fixture(t),check=schematicCheck(src,data,sch);
 assert.deepEqual(check.rows[0].pages,['P1.esch2']);
 const {request,candidate}=channelPlan(src,data,sch);
 assert.equal(candidate,src.replace('$A','$B'));assert.equal(request.schematicHash,sch.digest);
 data.pair.value.schematic.components.u.pinInfoMap[1].net='GND';
 const broken=schematicCheck(src,data,sch);
 assert.equal(broken.summary.pinErrors,1);assert.equal(broken.rows[0].ok,false);
 assert.throws(()=>channelPlan(src,data,sch),/不一致/);
 broken.rows[0].name='</script><script>';
 assert.ok(!schematicPage(broken).includes('</script><script>'));
});
test('foreign tab, changed properties, reused project and incomplete page inventory cannot verify a repair',t=>{
 const {src,sch,data}=fixture(t),before=schematicCheck(src,data,sch);
 for(const change of [p=>p.pages[0].parent='s',p=>p.pages.push(p.pages[0]),p=>p.target={...p.target,tabId:'other'},
  p=>p.pcb.components.u.props.Description='different']){
  const d=structuredClone(data);change(d.pair.value);assert.throws(()=>schematicCheck(src,d,sch));
 }
 const d=structuredClone(data);d.pair.value.pcb.components.u.props['Channel ID']=d.net.value.netlist.components.u.props['Channel ID']='$B';
 assert.throws(()=>checkLink(src.replace('$A','$B'),d,sch,before,data),/身份/);
});
test('desktop blocks mismatched pin, stale request or missing schematic capture before creating a trial',t=>{
 const {dir,src,sch,data}=fixture(t);
 const q=channelPlan(src,data,sch).request;
 for(const mode of ['stale','missing','pin']){
  const d=structuredClone(data),out=join(dir,mode);
  if(mode==='missing')delete d.pair;
  if(mode==='pin')d.pair.value.schematic.components.u.pinInfoMap[1].net='GND';
  const inspect=p=>{mkdirSync(p);return {data:d}};
  assert.throws(()=>runAgent(dir,{inspect,out,request:mode==='stale'?{...q,schematicHash:'old'}:q}),/未执行试修/);
  assert.ok(!existsSync(join(out,'trial')));
  assert.equal(JSON.parse(readFileSync(join(out,'report.json'),'utf8')).failed,true);
 }
});
