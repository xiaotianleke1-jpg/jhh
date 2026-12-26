import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {checkPair} from '../skills/routemind/scripts/validate.mjs';

const a=fileURLToPath(import.meta.url),b=fileURLToPath(new URL('agent.test.mjs',import.meta.url));
const make=(problems=[],extra=0)=>({ok:true,value:{ok:!problems.length,problems,
  summary:{error:problems.length+extra,warning:0,info:0}}});
const issue={type:'PAD_NET',id:'x',severity:'error',code:'REF_DANGLING'};
function check(x,y){
  return checkPair(a,b,(exe,args)=>{
    assert.equal(exe,'lceda-pro');assert.deepEqual(args.slice(0,3),['format','validate','--file']);
    return JSON.stringify(args[3]===a?x:y);
  });
}
test('format result cannot be promoted to native approval',()=>{
  assert.equal(check(make(),make()).status,'FORMAT_ONLY');
  const unchanged=check(make([issue]),make([issue]));
  assert.deepEqual(unchanged.added,[]);
  assert.equal(unchanged.status,'HOLD');
  const extra=check(make([issue]),make([issue,issue]));
  assert.deepEqual(extra.added,[issue]);
  const incomplete=check(make(),make([],2));
  assert.equal(incomplete.added,null);
  assert.equal(incomplete.status,'HOLD');
  assert.throws(()=>check(make(),{ok:false,error:{message:'offline'}}),/offline/);
});
