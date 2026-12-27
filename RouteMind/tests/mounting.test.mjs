import test from 'node:test';
import assert from 'node:assert/strict';
import {sector,recess} from '../skills/routemind/scripts/rim-geometry.mjs';
import {selectMounts,mountPage} from '../skills/routemind/scripts/mounting.mjs';
function rim(inner=80,outer=150){
 const xy=(r,t)=>[r*Math.cos(t),r*Math.sin(t)];
 const a=Math.PI/6;
 return [...xy(outer,a),'ARC',-30,outer,0,'ARC',-30,...xy(outer,-a),'L',...xy(inner,-a),
  'ARC',30,inner,0,'ARC',30,...xy(inner,a),'L',...xy(outer,a)];
}
test('圆环面积、弧向和内缘下界，保留外缘',()=>{
 const before=rim(),copy=before.slice(),s=sector(before,80),t=recess(before,80,5);
 assert.ok(Math.abs(s.area-Math.PI*(150**2-80**2)/6)<1e-6);
 assert.ok(t.lowerMil>=4.99&&t.reductionPct>5&&t.reductionPct<6);
 assert.deepEqual(before,copy);assert.deepEqual(t.path.slice(0,10),before.slice(0,10));
 assert.equal(t.outer,150);
});
test('变形、翻转、未闭合、直边穿孔及超限修改均拒绝',()=>{
 for(const [k,v] of [[3,30],[5,2],[8,0],[11,0],[14,40],[21,'ARC'],[23,1]]){
  const p=rim();p[k]=v;assert.throws(()=>recess(p,80,4));
 }
 for(const gap of [0,-1,11,Infinity,NaN])assert.throws(()=>recess(rim(),80,gap));
 assert.throws(()=>recess(rim(),81,5));
 assert.throws(()=>recess(rim(100,150),100,7.5),/面积/);
});
const preview={source:'x',groups:[{ref:'MH1',pads:[1]},{ref:'MH2',pads:[2]}]};
const req={action:'recess-mounts',sha256:'x',groups:preview.groups.slice(1),acceptContactChange:true};
test('仅允许用户选择的完整安装孔，拒绝旧板、重复、坐标注入及缺少确认',()=>{
 assert.deepEqual(selectMounts(preview,req),req.groups);
 for(const v of [{groups:[]},{groups:req.groups.concat(req.groups)},{groups:[{ref:'MH2',pads:[3]}]},
  {sha256:'y'},{override:true},{action:'trial'},{acceptContactChange:false}]){
  assert.throws(()=>selectMounts(preview,{...req,...v}));
 }
});
test('离线复核页隔离工程文本',()=>{
 const page=mountPage({...preview,source:'</script><script>malicious()'});
 assert.ok(!page.includes('<script>malicious'));
 assert.match(page,/default-src 'none'/);
});
