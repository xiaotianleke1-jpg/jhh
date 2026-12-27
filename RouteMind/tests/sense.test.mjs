import {test} from 'node:test';
import assert from 'node:assert/strict';
import {senseGroups,sensePage} from '../skills/routemind/scripts/sense.mjs';
import {comparePins,headerConflict,matchSheets} from '../skills/routemind/scripts/sense-link.mjs';

function fixture(){
 const components={},cases=[];
 function part(ref,nets,value=''){
  components[ref]={props:{Designator:ref,'Unique ID':ref,Value:value},pinInfoMap:
   Object.fromEntries(nets.map((net,i)=>{const number=net?String(i+1):'';return [number,{number,net}]}))};
 }
 function tie(ref,x,y){
  part(ref,[x,y,'']);
  cases.push({kind:'BRIDGE_REVIEW',ref,pads:[{num:'1',net:x},{num:'2',net:y},{num:'',net:''}],overlaps:[1,1],count:3});
 }
 part('L1',['a','b']);tie('R1','a','c');tie('R2','d','b');
 part('R3',['e','c']);part('R4',['d','f']);part('C1',['d','e']);
 part('U1',['g','h','e','f','i']);
 return {part,components,cases,run:()=>senseGroups(components,cases)};
}
test('按连接关系匹配，不依赖网络别名、端子顺序或相邻引脚',()=>{
 const v=fixture().run();
 assert.equal(v.violations,6);assert.deepEqual(v.pending,[]);
 assert.deepEqual(v.groups[0].legs.map(l=>[l.bridge.ref,l.sense.net,l.chip,l.pin]),[['R1','c','U1','3'],['R2','d','U1','4']]);
});
test('同一电源轨或跨接电容不足以唯一匹配时不猜测',()=>{
 const x=fixture();x.part('L2',['a','b']);
 assert.equal(x.run().groups.length,0);assert.equal(x.run().pending.length,2);
 const y=fixture();delete y.components.C1;assert.equal(y.run().groups.length,0);
 const z=fixture();z.components.R4.props.Value='10k /NI';assert.equal(z.run().groups.length,0);
});
test('拒绝缺失搭接、焊盘改网、引脚编号不一致及重复图元',()=>{
 for(const fn of [x=>x.cases[0].overlaps[1]=0,x=>x.cases[1].pads[0].net='bad',
   x=>x.components.U1.pinInfoMap['1'].number='9',x=>x.cases.push(x.cases[0])]){
  const x=fixture();fn(x);assert.throws(x.run);
 }
});
test('复核页只读且不运行图纸传入的脚本',()=>{
 const page=sensePage({source:'</script><script>invalid()'});
 assert.ok(!page.includes('<script>invalid'));assert.match(page,/default-src 'none'/);
});

test('只有端点全集相同的自动名称才可归并，分裂、命名网和漏脚单列',()=>{
 const {components:a,part}=fixture();
 part('R3',['$x','c']);part('U1',['g','h','$x','f','i']);
 const b=structuredClone(a);
 b.R3.pinInfoMap['1'].net='$y';b.U1.pinInfoMap['3'].net='$y';
 const x=comparePins(a,b);assert.deepEqual(x.aliases,[['$x','$y']]);assert.deepEqual(x.differences,[]);
 b.U1.pinInfoMap['3'].net='named';assert.equal(comparePins(a,b).aliases.length,0);
 b.R3.pinInfoMap['1'].net='named';assert.equal(comparePins(a,b).aliases.length,0);
 delete b.R3.pinInfoMap['1'];assert.equal(comparePins(a,b).differences.find(t=>t.ref==='R3').sch,null);
 b.R1.pinInfoMap[''].net='named';assert.throws(()=>comparePins(a,b),/无编号/);
});
test('排针按实际孔阵列推断，非正交、有孔或孔位不符时不报缺孔',()=>{
 const obj=skip=>({props:{Designator:'J1'},pinInfoMap:Object.fromEntries([1,2,3,4,5,6,7,8,9,10].filter(n=>n!==skip)
  .map(n=>[n,{net:n===9?'':'N'}]))});
 const rows=Object.keys(obj(2).pinInfoMap).map(num=>({num,hole:'ROUND',xy:[40+100*((num-1)%2),20+Math.floor((num-1)/2)*100]}));
 const holes=rows.map(p=>({xy:p.xy,diameter:40,length:40}));
 const scan=()=>headerConflict(obj(9),obj(2),rows,[0,0],holes);
 assert.deepEqual(scan().missing,[140,20]);assert.deepEqual(scan().extra,[40,420]);
 holes.push({xy:[140,20],length:12,diameter:12});assert.equal(scan(),undefined);holes.pop();
 rows.find(p=>p.num==='4').xy[1]++;assert.equal(scan(),undefined);
});
test('不接受其他图页或不同工程的双网表',()=>{
 const data={net:{value:{target:{parentProjectUuid:'x'}}},pair:{ok:true,value:{project:'y'}}};
 assert.throws(()=>matchSheets(data,{pages:[]},[],{}),/同一工程/);
});
