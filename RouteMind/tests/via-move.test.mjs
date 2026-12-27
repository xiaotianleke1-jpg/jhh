import {test} from 'node:test';
import assert from 'node:assert/strict';
import {doglegs,pickMoves} from '../skills/routemind/scripts/via-move.mjs';
import {sameDiameter,viaFlashes} from '../skills/routemind/scripts/via-verify.mjs';

test('breakouts connect both ends and use only orthogonal and 45 degree legs',()=>{
 for(const x of [-32,0,32])for(const y of [-21,0,21]){
  if(!x&&!y)continue;
  const paths=doglegs([0,0],[x,y]);
  assert.equal(paths.length,x&&y?2:1);
  for(const path of paths){
   assert.deepEqual(path[0],[0,0]);assert.deepEqual(path.at(-1),[x,y]);
   for(let i=1;i<path.length;i++){
    const [dx,dy]=path[i].map((n,j)=>Math.abs(n-path[i-1][j]));
    assert.ok(Math.max(dx,dy)>=3&&(!dx||!dy||dx===dy));
   }
  }
 }
});
test('skip collapsed and tiny doglegs',()=>{
 assert.deepEqual(doglegs([0,0],[0,0]),[]);
 assert.deepEqual(doglegs([1,1],[10,12]),[]);
 assert.equal(doglegs([0,0],[15,15]).length,1);
});
const expected={action:'move-vias',sha256:'pcb',schematicHash:'sch',moves:[
 {id:'via-1',net:'SIG',to:[4,5],after:[[1,[0,1],[4,5]]]},
 {id:'via-2',net:'EN',to:[8,5],after:[[1,[0,5],[8,5]]]}]};
test('selection must match an ordered subset, including the full geometry',()=>{
 assert.deepEqual([...pickMoves(expected,{...expected,moves:expected.moves.slice(1)})],['via-2']);
 assert.deepEqual([...pickMoves(expected,expected)],['via-1','via-2']);
});
for(const [name,edit] of [
 ['empty',t=>t.moves=[]],['reordered',t=>t.moves.reverse()],['duplicate',t=>t.moves.push(t.moves[0])],
 ['wrong board',t=>t.sha256='other'],['wrong diagram',t=>t.schematicHash='changed'],
 ['changed via',t=>t.moves[0].to[0]++],['other layer',t=>t.moves[1].after[0][0]++],
 ['renamed net',t=>t.moves[0].net='VCC'],['extra override',t=>t.force=true]
])test('refuse '+name,()=>{
 const t=structuredClone(expected);edit(t);assert.throws(()=>pickMoves(expected,t));
});
test('host diameter must be exact or on the observed grid, never an arbitrary nearby value',()=>{
 assert.ok(sameDiameter(17.7165,17.7165));
 assert.ok(sameDiameter(17.7165,17.8));
 for(const value of [17.7,17.75,17.9,0,NaN])assert.ok(!sameDiameter(17.7165,value));
});
const text=['G04 Scale: 100 percent, Rotated: No, Reflected: No*','%FSLAX45Y45*%','%MOMM*%',
 '%ADD10C,0.508*%','G04 Via Start*','G54D10*','G01X2540Y-5080D03*','G04 Via End*','M02*'].join('\n');
test('read via flash in mil, including signed coordinates',()=>{
 assert.deepEqual(viaFlashes(text),[{id:'',xy:[1,-2],diameter:20,length:20,slot:false}]);
});
for(const [name,from,to] of [
 ['negative polarity','G04 Via Start*','%LPC*%\nG04 Via Start*'],
 ['missing end','G04 Via End*',''],['missing tool','G54D10*',''],['rectangular flash','C,0.508','R,0.508X0.508'],
 ['track stroke','D03*','D01*'],['rotation','Rotated: No','Rotated: Yes']
])test('reject '+name,()=>assert.throws(()=>viaFlashes(text.replace(from,to))));
