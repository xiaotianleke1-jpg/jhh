// Replay the four local native captures. Do not publish board data.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readdirSync} from 'node:fs';
import {json,project} from '../skills/routemind/scripts/agent-host.mjs';
import {mountPreview,mountPlan,verifyMount} from '../skills/routemind/scripts/mounting.mjs';
import {camFiles} from '../skills/routemind/scripts/cam-files.mjs';
import {compareRims} from '../skills/routemind/scripts/rim-plots.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';

const dir=process.argv[2],read=f=>json(join(dir,f)),board=f=>project(join(dir,f)).src;
const capture=d=>Object.fromEntries(readdirSync(join(dir,d)).filter(f=>/^host-\w+\.json$/.test(f))
 .map(f=>[f.slice(5,-5),read(d+'/'+f)]));
const src=board('source'),data=capture('source'),req=read('selected.json');
const preview=mountPreview(src,data),trial=capture('trial'),last=capture('poured');
const candidate=mountPlan(src,data,req);
assert.equal(sha(candidate),sha(board('trial')));
const v=verifyMount(src,data,req,candidate,trial,board('rebuild'),read('rebuild/repour.json'),board('poured'),last);
assert.deepEqual(v,read('recheck.json'));
assert.deepEqual(v,read('poured/verified.json'));
assert.deepEqual(v.items,['MH5','MH7']);
assert.deepEqual([v.removed,v.drc,v.ratlines,v.holes,v.poured.outlines,v.plots.regions],[8,42,0,5659,94,24]);
const single=mountPlan(src,data,{...req,groups:req.groups.slice(1)}).split('\n');
const changes=src.split('\n').flatMap((l,i)=>l===single[i]?[]:[i]);
assert.deepEqual(changes,preview.groups[1].pads.map(p=>p.line));
const files=d=>camFiles(d.cam,d.net.value.target);
const a=files(data),b=files(last),corrupt=(name,fn)=>{
 const edited=new Map(b);
 edited.set(name,fn(b.get(name)));
 assert.notEqual(sha(b.get(name)),sha(edited.get(name)));
 assert.throws(()=>compareRims(a,edited,req.groups));
};
corrupt('Drill_NPTH_Through.DRL',s=>s.replace(/X-?\d+\./,'X9999.'));
corrupt('FlyingProbeTesting.json',s=>{
 const t=JSON.parse(s);t.pins.rows.find(row=>row[1]==='MH7_4')[9]++;return JSON.stringify(t);
});
const g=req.groups[0],p=g.pads[0],x='X'+Math.round((g.xy[0]+p.after[0])*2540);
corrupt('Gerber_TopPasteMaskLayer.GTP',s=>s.replaceAll(x,'X9000000'));
corrupt('Gerber_TopSolderMaskLayer.GTS',s=>s.replace(/G02X/,'G03X'));
console.log(JSON.stringify({status:v.status,sample:'X86-PC / timing experiment',method:'native offline copies + replay',
 projects:4,source:v.source,trial:v.hash,reopened:v.poured.hash,selected:v.items,removed:v.removed,
 drc:[read('report.json').drc,v.drc],ratlines:v.ratlines,holes:v.holes,repoured:v.poured.outlines,
 maxAreaLossPercent:Math.max(...req.groups.flatMap(g=>g.pads.map(p=>p.reductionPct))),
 files:v.files,plots:v.plots,singleMountChangedRows:changes.length,rejected:['drill','probe','paste','mask']}));
