import {test} from 'node:test';
import assert from 'node:assert/strict';
import {route} from '../skills/routemind/scripts/route.mjs';
import {review} from '../skills/routemind/scripts/review.mjs';
import {audit,parseBoard,sha,lineDistance} from '../skills/routemind/scripts/copper.mjs';
import {source,request,rules} from '../examples/window.mjs';
import {gap,board,line,via} from '../examples/fixtures.mjs';

test('four layers, preserved originals, connected routes, explicit clearance and bounds',()=>{
  const {candidate,report}=route(source,rules,request);
  assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
  assert.equal(report.attempts.length,4);
  const after=parseBoard(candidate),before=parseBoard(source);
  assert.deepEqual(audit(after,rules).counts,{});
  for(const s of before.shapes)assert.deepEqual(s.value,after.items.get(s.id).value);
  for(const [i,connection] of request.connections.entries()){
    const l=before.items.get(connection.from[0]),r=before.items.get(connection.to[0]);
    const tracks=after.shapes.filter(s=>s.net===l.net&&!before.items.has(s.id));
    assert.ok(tracks.length>=3);
    assert.deepEqual(tracks[0].a,l.b);
    assert.deepEqual(tracks.at(-1).b,r.a);
    for(const [j,t] of tracks.entries()){
      if(j)assert.deepEqual(t.a,tracks[j-1].b);
      assert.equal(t.layer,[1,15,16,2][i]);
      for(const [x,y] of [t.a,t.b])assert.ok(x>=6&&x<=194&&y>=6&&y<=94);
      for(const z of before.shapes.filter(o=>o.net!==t.net&&o.layer===t.layer))
        assert.ok(lineDistance(t.a,t.b,z.a,z.b)>=z.r+t.r+rules.clearanceMil-1e-7);
    }
  }
});
test('no partial route when another net is protected, window blocked, or input stale',()=>{
  const job=request.connections[0];
  assert.throws(()=>route(source,rules,{...request,sha256:'bad'}),/指纹/);
  assert.throws(()=>route(source,rules,{...request,reviewedWindow:false}));
  const limited={...request,connections:[job,request.connections[1]]};
  assert.equal(route(source,{...rules,protectNets:['SIG1']},limited).candidate,null);
  const blocked={...job,bounds:[0,35,200,65]};
  assert.equal(route(source,rules,{...request,connections:[blocked]}).report.status,'HOLD');
  assert.equal(route(source,rules,{...request,connections:[job,job]}).candidate,null);
});
test('short bridge closes gap, via obstructs both layers, reject existing loop',()=>{
  const run=s=>route(s,{clearanceMil:2,maxGapMil:10},{reviewedWindow:true,sha256:sha(s),
    connections:[{from:['l','b'],to:['r','b'],bounds:[0,-10,60,10],stepMil:2}]});
  assert.equal(run(gap).report.status,'NEEDS_NATIVE_REVIEW');
  assert.equal(run(gap+via('v','GND',24,0)).candidate,null);
  const loop=board([line('l','SIG',0,0,20,0),line('r','SIG',48,0,28,0),
    line('x','SIG',0,0,24,24),line('y','SIG',24,24,48,0)]);
  assert.match(run(loop).report.attempts[0].reason,/回路/);
});
test('reserves a narrow channel by changing net order when greedy routing fails',()=>{
  const src=board([
    line('a','SIG',0,50,20,50),line('b','SIG',180,50,200,50),
    line('c','GND',0,20,20,20),line('d','GND',180,20,200,20),
    line('barrier','B',100,36,100,85,{locked:true})
  ]);
  const job={sha256:sha(src),reviewedWindow:true,connections:[
    {from:['a','b'],to:['b','a'],stepMil:5,bounds:[0,0,200,110]},
    {from:['c','b'],to:['d','a'],stepMil:5,bounds:[0,14,200,26]}
  ]};
  const {report,candidate}=route(src,{clearanceMil:4},job);
  assert.match(report.attempts[0].reason,/路径/);
  assert.deepEqual(report.order,[1,0]);
  assert.equal(report.changed.length,5);
  assert.deepEqual(audit(parseBoard(candidate),{clearanceMil:4}).counts,{});
});
test('review does not inject raw board text into document markup',()=>{
  const s=gap.replaceAll('SIG','</script><img src=x>');
  const page=review(s,{});
  assert.equal(page.includes('</script><img'),false);
  assert.equal(page.match(/<\/script>/g).length,1);
  assert.throws(()=>review(gap,{},source),/不同 PCB/);
});
