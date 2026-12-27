import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fillGrid,boundaryDistance,traceBands,compareBands,requireBands,allPairs,pairStats} from '../skills/routemind/scripts/plane-width.mjs';
import {planeSample,planePage,comparePlane} from '../skills/routemind/scripts/compare-plane.mjs';
import {feedRoom,verifyBands,sectionLimits,bandFits,originalBand} from '../skills/routemind/scripts/plane-relief.mjs';

const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const square=rect(0,0,24,18);
const slot=[...square,...rect(9,3,5,7),[0,0]];
const via=(id,x,y)=>({via:true,id,net:'P',r:2,a:[x,y],b:[x,y]});
const make=(path,sites=[via('a',4,8),via('b',19,8)])=>({
 regions:new Map([[16,[{path,vias:sites,net:'P'}]]])
});
const r={net:'P',via:'a',layer:16,land:'U1.2'};
const guard={net:'P',layer:16,preserve:true,clearance:2,ids:new Set(['a','b'])};

test('distance transform matches exhaustive Euclidean distance including a hole and a retraced edge',()=>{
 for(const shape of [slot,slot.slice().reverse(),rect(-5,-10,15,19)]){
  const grid=fillGrid(shape),{cells,w}=grid,empty=[];
  cells.forEach((x,i)=>{if(!x)empty.push(i)});
  boundaryDistance(grid);
  for(const [i,c] of cells.entries()){
   let min=Infinity;
   for(const j of empty)min=Math.min(min,(i%w-j%w)**2+(Math.floor(i/w)-Math.floor(j/w))**2);
   assert.equal(c,min);
  }
 }
});
test('widest route goes around a cutout and each leg stays on copper',()=>{
 const g=fillGrid(slot);boundaryDistance(g);
 const [t]=traceBands(g,[4,8],[[19,8]]);
 assert.equal(t.mil,7);assert.ok(t.path.some(p=>p[1]>10));
 assert.equal(g.cells[g.index([11,7])],0);
 for(let i=1;i<t.path.length;i++){
  let a=g.index(t.path[i-1]),b=g.index(t.path[i]);
  const d=(Math.floor(a/g.w)===Math.floor(b/g.w)?1:g.w)*Math.sign(b-a);
  for(let j=a;j!==b;j+=d)assert.ok(g.cells[j]>=16);
 }
 const cut=fillGrid([...square,...rect(11,0,2,18),[0,0]]);
 boundaryDistance(cut);assert.equal(traceBands(cut,[4,8],[[19,8]])[0],null);
});
test('raster paths match an independent exhaustive threshold flood for arbitrary small boards',()=>{
 let seed=21;const draw=()=>((seed=seed*16807%2147483647)/2147483647);
 for(let trial=0;trial<35;trial++){
  const g=fillGrid(rect(0,0,20,20)),{cells,w,index}=g;
  for(let k=0;k<28;k++)cells[index([3+Math.floor(draw()*14),2+Math.floor(draw()*16)])]=0;
  const src=[2,9],dst=[17,9];
  boundaryDistance(g);
  let largest=0;
  for(const d of [...new Set(cells)].filter(t=>t&&t<=cells[index(src)])){
   const found=new Set([index(src)]);
   for(const i of found)for(const n of [i+1,i-1,i+w,i-w])if(cells[n]>=d)found.add(n);
   if(found.has(index(dst)))largest=Math.max(largest,d);
  }
  assert.equal(traceBands(g,src,[dst])[0]?.mil,largest?+((2*Math.sqrt(largest)-1).toFixed(3)):undefined);
 }
});
test('two-grid verification refuses a narrower, disconnected or incomplete supply route',()=>{
 const before=make(square),narrow=make(slot),detours=[{relief:r},{relief:r}];
 const stable=compareBands(before,before,detours);
 assert.equal(stable.length,1);assert.equal(stable[0].count,1);
 requireBands(stable);
 const loss=compareBands(before,narrow,detours);
 assert.ok(loss[0].stats.some(t=>t.loss>0));
 assert.throws(()=>requireBands(loss),/变窄/);
 assert.throws(()=>requireBands([]),/缺少/);
 stable[0].stats.pop();assert.throws(()=>requireBands(stable),/变窄/);
 assert.throws(()=>compareBands(before,make(square,[via('a',4,8)]),detours),/不在同一块/);
 assert.throws(()=>compareBands(before,make([...square,...rect(11,0,2,18),[0,0]]),detours),/连续/);
});
test('invalid plot, excessive allocation, coincident or external witnesses are rejected',()=>{
 assert.throws(()=>fillGrid(square.slice(1)),/闭合/);
 assert.throws(()=>fillGrid(rect(1,1,5000,5000)),/过大/);
 assert.throws(()=>fillGrid(square,0),/采样/);
 const g=fillGrid(slot);boundaryDistance(g);
 assert.throws(()=>traceBands(g,[1,1],[[1.1,1.2]]),/重合/);
 assert.throws(()=>traceBands(g,[1,1],[[90,2]]),/范围/);
 assert.throws(()=>traceBands(g,[1,1],[[10,8]]),/边界外/);
});
test('supply feed screening includes inset and ignores own net and tracks on other layers',()=>{
 const wire=(net,layer,x)=>({net,layer,a:[x,1],b:[x,11],r:1});
 const board={shapes:[wire('P',16,2),wire('B',15,1),wire('C',16,14),{...via('u',19,5),net:'Q'}]};
 assert.equal(feedRoom(board,guard,[0,5]),22);
 const job={copper:[via('x',0,5)],v:via('x',0,5)},q=via('y',19,5);
 assert.equal(bandFits(job,q,guard,9,board.shapes),false);
 board.shapes.splice(2,1);
 assert.equal(bandFits(job,q,guard,9,board.shapes),true);
 assert.equal(bandFits(job,q,guard,12,board.shapes),false);
 assert.equal(originalBand(make(rect(3,1,10,8)),job,q,guard),10);
 assert.throws(()=>originalBand(make(slot),job,q,guard),/截线/);
});
test('a missing, different or narrower measured cut cannot satisfy an original section limit',()=>{
 const cuts=[{net:'A',land:'R1.1',layer:16,before:{mil:22.64},after:{mil:22.64}}],limits=sectionLimits(cuts);
 verifyBands(cuts,limits);
 for(const edit of [t=>t.after=null,t=>t.after.mil-=.0001,t=>t.before.mil++,t=>t.net='B',t=>t.layer=15]){
  const copy=structuredClone(cuts);edit(copy[0]);assert.throws(()=>verifyBands(copy,limits));
 }
 assert.throws(()=>verifyBands([],limits),/数目/);
 assert.throws(()=>sectionLimits([{...cuts[0],before:null}]),/原始/);
});

test('all pairs agree with point-to-set floods through bends, holes and disjoint regions',()=>{
 for(const path of [slot,square,[...square,...rect(11,0,2,18),[0,0]]])for(const step of [.8,1]){
  const points=[[3,3],[4,14],[19,4],[20,14],[5,8],[16,9]];
  const g=fillGrid(path,step);boundaryDistance(g);
  const matrix=allPairs(g,points);
  for(const [i,p] of points.entries()){
   const result=traceBands(g,p,points.filter((_,j)=>j!==i));
   assert.deepEqual(result.map(v=>v?.mil??null),matrix[i].filter((_,j)=>i!==j));
  }
  const same=pairStats(matrix,matrix);
  assert.equal(same.missing,path!==slot&&path!==square?9:0);
  assert.deepEqual([same.count,same.decreased,same.increased],[15,0,0]);
 }
});
test('a remote bottleneck is rejected even when both witness samples are stable',()=>{
 const valid=compareBands(make(square),make(square),[{relief:r}]);
 const t=valid[0];
 for(const patch of [{count:0},{decreased:1},{missing:1},{loss:.001},{step:2}]){
  const copy=structuredClone(t);
  Object.assign(copy.pairs[0],patch);
  assert.throws(()=>requireBands([copy]),/供电孔对/);
 }
});
test('manual overlay pairs by via identity and refuses ambiguous or missing membership',()=>{
 const a=via('a',3,7),b=via('b',20,6),regions=make(square,[b,a]).regions;
 const first=planeSample(regions,'P',16);
 assert.deepEqual(first.xy,[a.a,b.a]);
 const next=planeSample(make(square,[a,b]).regions,'P',16,first.keys);
 assert.deepEqual(first,next);
 assert.throws(()=>planeSample(regions,'OTHER',16),/唯一/);
 assert.throws(()=>planeSample(regions,'P',16,['a','c']),/标识/);
 regions.get(16).push({...regions.get(16)[0]});
 assert.throws(()=>planeSample(regions,'P',16),/唯一/);
 assert.throws(()=>comparePlane([],'P',16),/需要网络/);
 const page=planePage({net:'</script><img src=x>$&'});
 assert.ok(!page.includes('<img')&&!page.includes('/*DATA*/'));
});
