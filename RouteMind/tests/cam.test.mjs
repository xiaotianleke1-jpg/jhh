import {test} from 'node:test';
import assert from 'node:assert/strict';
import {camFiles,drillFile,topRects,plotStream,fileDigests} from '../skills/routemind/scripts/cam-files.mjs';
import {matchHoles} from '../skills/routemind/scripts/cam.mjs';
const drl=[';TYPE=PLATED',';Layer: PTH_Through','M48','METRIC,LZ,0000.00000','T01C0.25400','%','G05','G90',
 'T01','X0.25400Y-0.50800','X1.27000Y0.25400G85X0.50800Y0.25400','M30'].join('\n');
const read=s=>drillFile(s,'PTH_Through');
test('drill file uses absolute millimeters, preserves G85 slot width, length and direction',()=>{
 const holes=read(drl);
 const expected=[{id:'1',xy:[10,-20],diameter:10,length:10,slot:false},
  {id:'2',xy:[35,10],diameter:10,length:40,angle:0,slot:true}];
 matchHoles(holes,expected,'PTH');
 for(const diff of [{slot:false},{diameter:12},{angle:90},{length:39},{xy:[35.01,10]}])
  assert.throws(()=>matchHoles(holes,[expected[0],{...expected[1],...diff}],'PTH'),/孔位/);
 assert.throws(()=>matchHoles([holes[0],holes[0]],expected,'PTH'),/孔位/);
 assert.throws(()=>matchHoles(holes,expected.slice(0,1),'PTH'),/总数/);
});
test('drills never guess units, incremental coordinates, plating or implicit decimals',()=>{
 for(const [a,b] of [['METRIC','INCH'],['G90','G91'],['PLATED','NON_PLATED'],['0.25400Y','25400Y'],
  ['G85','G01'],['T01\nX','T02\nX'],['M30','']])assert.throws(()=>read(drl.replace(a,b)));
});
const top=['G04 EasyEDA Pro v4.1.140, 2026-12-27 03:50:50*','%FSLAX45Y45*%','%MOMM*%',
 '%ADD10R,0.127X0.4318*%','%ADD11C,0.5*%','G75*','G04 Pad Start*','G54D10*',
 'G01X2540Y-5080D03*','G04 Pad End*','M02*'].join('\n');
test('rectangular pad flashes follow the active aperture and explicit scale',()=>{
 assert.deepEqual(topRects(top),[{xy:[1,-2],w:5,h:17}]);
 for(const [a,b] of [['%MOMM*%','%MOIN*%'],['G75*','%LPC*%'],['G54D10','G54D12'],['G04 Pad End*','']])
  assert.throws(()=>topRects(top.replace(a,b)));
});
test('plot comparison tolerates unused aperture and numbering differences but preserves selected dimensions and polarity',()=>{
 const val=s=>fileDigests(new Map([['Gerber_TopLayer.GTL',s]]),true);
 const other=top.replaceAll('D10','D29').replace('0.5*%','0.7*%').replace('03:50:50','03:52:33');
 assert.deepEqual(val(top),val(other));
 for(const [a,b] of [['0.127','0.128'],['G75*','%LPC*%'],['2540','2541'],['D03','D02'],['G54D10','G54D11']])
  assert.notDeepEqual(val(top),val(top.replace(a,b)));
 assert.throws(()=>plotStream(top.replace('G54D10*','D10*')));
 assert.throws(()=>plotStream(top.replace('G54D10*','G54D12*')));
});
test('an archive for a different session or a broken central directory is rejected',()=>{
 const target={uuid:'u',tabId:'t',documentType:3,parentProjectUuid:'p'};
 const cam={ok:true,value:{target,size:28,archive:Buffer.alloc(28).toString('base64')}};
 assert.throws(()=>camFiles(cam,{...target,tabId:'wrong'}),/图页/);
 assert.throws(()=>camFiles(cam,target),/目录/);
});
