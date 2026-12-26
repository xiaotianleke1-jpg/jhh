import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const run=new (Object.getPrototypeOf(async()=>{}).constructor)('eda','__CLI__',
  readFileSync(new URL('../skills/routemind/scripts/eda-stage.js.txt',import.meta.url),'utf8'));
const input={action:'route-copy',confirmCopy:true,project:'p',uuid:'b',tab:'t',nets:['A','B']};
function mock({initial=[],after=[],fail=false,switchDoc=false,passed=true}={}){
  const calls=[];
  const doc={documentType:3,parentProjectUuid:'p',uuid:'b',tabId:'t'};
  const eda={
    dmt_SelectControl:{getCurrentDocumentInfo:()=>doc},
    pcb_Net:{getAllNets:()=>['A','B','LOCK'].map(net=>({net,length:1}))},
    pcb_Drc:{check:(_strict,_ui,detail)=>{if(switchDoc)doc.tabId='other';return detail?(calls.length?after:initial):passed;}},
    pcb_Document:{autoRouting:params=>{
      calls.push(params);
      return {success:true,totalNetsCount:2,successNetsCount:fail?1:2,failedNets:fail?['B']:[]};
    }}
  };
  return {calls,invoke:args=>run(eda,{args})};
}
test('mock host reads by default; no writes on stale IDs, missing copy, DRC or unknown nets',async()=>{
  const h=mock();assert.equal((await h.invoke()).status,'READ_ONLY');
  for(const bad of [{tab:'different'},{confirmCopy:false},{project:''},{nets:['unknown']},{nets:[]},{nets:['A','A']}]){
    await assert.rejects(h.invoke({...input,...bad}));
  }
  assert.equal(h.calls.length,0);
  for(const cfg of [{initial:[1]},{initial:null},{switchDoc:true},{passed:false},{passed:null}]){
    const m=mock(cfg);await assert.rejects(m.invoke(input));assert.equal(m.calls.length,0);
  }
});
test('mock host uses exact net scope and KEEP; failures or new DRC stop the next stage',async()=>{
  const m=mock();
  assert.equal((await m.invoke(input)).status,'REVIEW_CONNECTIVITY');
  assert.deepEqual(m.calls,[{RoutingNets:['A','B'],existingPrimitiveMode:'keep'}]);
  for(const cfg of [{fail:true},{after:['violation']}]){
    assert.equal((await mock(cfg).invoke(input)).status,'HOLD');
  }
});
