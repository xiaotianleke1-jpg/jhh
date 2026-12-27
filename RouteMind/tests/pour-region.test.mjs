import test from 'node:test';
import assert from 'node:assert/strict';
import {copperRegions,inside,regionMap} from '../skills/routemind/scripts/pour-region.mjs';
const wrap=(path,region=true)=>[
 '%FSLAX45Y45*%','%MOMM*%','G04 Scale: 100 percent, Rotated: No, Reflected: No*',
 'G75*','G04 Copper Start*',...(region?['G36*',...path,'G37*']:path),'G04 Copper End*','M02*'
].join('\n');
const wire=points=>points.map(([x,y],i)=>'G01X'+Math.round(x*2540)+'Y'+Math.round(y*2540)+(i?'D01*':'D02*'));
const box=[[0,0],[50,0],[50,50],[0,50],[0,0]];
test('a positive pour retains a cutout and excludes its retraced slit and boundary',()=>{
 const path=[[0,0],[50,0],[50,50],[0,50],[0,25],[10,25],[10,40],[40,40],[40,10],[10,10],[10,25],[0,25],[0,0]];
 const [r]=copperRegions(wrap(wire(path)),[100,-50]);
 assert.deepEqual(r.bounds,[100,-50,150,0]);
 assert.equal(inside(r,[145,-25]),true);
 assert.equal(inside(r,[125,-25]),false);
 assert.equal(inside(r,[105,-25]),false);
 assert.equal(inside(r,[100.01,-25]),false);
 assert.equal(inside(r,[145,-25],6),false);
});
test('clockwise and counter-clockwise arcs, including negative coordinates',()=>{
 const [circle]=copperRegions(wrap(['G01X-25400Y0D02*','G03X25400Y0I25400J0D01*','G03X-25400Y0I-25400J0D01*']));
 assert.ok(inside(circle,[0,-8])&&inside(circle,[0,8]));
 assert.ok(!inside(circle,[9,9]));
 const [half]=copperRegions(wrap(['G01X-25400Y0D02*','G02X25400Y0I25400J0D01*','G01X-25400Y0D01*']));
 assert.ok(inside(half,[0,4])&&!inside(half,[0,-4]));
});
test('unknown paths and ambiguous polarity cannot supply copper evidence',()=>{
 const rows=wire(box),data=wrap(rows);
 for(const s of [wrap(rows.slice(0,-1)),wrap([...rows,...rows]),data.replace('G36*','%LPC*%\nG36*'),
  data.replace('G75*',''),data.replace('G37*',''),data.replace('G04 Copper Start*','G04 Other Start*'),
  data.replace('G01X127000Y0D01*','G02X127000Y0I2000J0D01*')])assert.throws(()=>copperRegions(s));
});
test('via centres give evidence for only the region containing them, not every pour on the layer',()=>{
 const board={features:[{kind:'FP_VIA',net:'GND',a:[3,3]}],shapes:[{via:true,net:'GND',a:[40,40]},
  {via:true,net:'S',a:[50.1,47]}],layers:new Map([[2,'BOTTOM']])};
 const files=new Map([['Gerber_BottomLayer.GBL',wrap(wire(box))]]);
 const [r]=regionMap(board,files,[0,0]).get(2);
 assert.equal(r.net,'GND');assert.equal(r.vias.length,2);
 board.shapes[1].a=[20,20];
 assert.throws(()=>regionMap(board,files,[0,0]),/异网/);
});
