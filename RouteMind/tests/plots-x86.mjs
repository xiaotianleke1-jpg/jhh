// Offline replay of the --trial --repour output. No raw board files in Git.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sha} from '../skills/routemind/scripts/copper.mjs';
import {suggestTerminals,recheckTerminals,recheckTerminalPours} from '../skills/routemind/scripts/terminals.mjs';
import {plotEvidence,verifyPlots} from '../skills/routemind/scripts/terminal-plots.mjs';
const read=f=>readFileSync(join(process.argv[2],f),'utf8'),json=f=>JSON.parse(read(f));
const load=p=>Object.fromEntries(['fmt','net','pads','drc','lines','lengths','cam'].map(k=>[k,json(p+'/host-'+k+'.json')]));
const pcb=p=>read(p+'/pcb/PCB.epcb2');
const src=pcb('source'),a=load('source'),trial=pcb('trial'),b=load('trial'),r=json('report.json');
assert.equal(sha(src),'cfe3ab307ea41c98c123a39860980d9b530bd25b74eafe224300782f4c1c2fb4');
assert.equal(sha(trial),'ce1c5fc5722cdf863ab8d88f2a7104dd09b3c93769c97827c7b34b7e3e854e31');
const targets=new Set(a.drc.value.before.ratlines.flatMap(t=>[t.startId,t.endId]));
const first=plotEvidence(src,a,targets);
// No reference board or exported request supplied to the planner.
const plan=suggestTerminals(src,a,first);
assert.equal(plan.report.counts.OPEN,5);
assert.deepEqual(plan.blocked,[]);
assert.deepEqual(plan.request,json('selected.json'));
assert.ok(plan.preview.candidate===trial);
assert.deepEqual(plan.request.regions.map(t=>t.safeRule),['BGA']);
assert.equal(plan.request.jobs.filter(j=>j.reviewPolygonHole).length,1);
assert.deepEqual(plan.request.jobs.filter(j=>j.reviewPolygonHole).map(t=>t.label),['U5.16']);
const noHole=suggestTerminals(src,a,{...first,contacts:new Map()});
assert.equal(noHole.request.jobs.length,4);assert.deepEqual(noHole.blocked.map(g=>g.name),['DP162']);
const basic=suggestTerminals(src,a);
assert.deepEqual(basic.request.jobs.map(j=>j.net),['USB_PN1','USB_PP1']);
const result=recheckTerminals(src,a,plan.request,trial,b);
const geometry=verifyPlots(first,trial,b,result);
assert.deepEqual([geometry.top,geometry.bottom,geometry.drills,geometry.probePads],[3,2,5659,6521]);
assert.equal(geometry.contacts.length,1);assert.equal(geometry.contacts[0].sides,7);
assert.deepEqual(result.ratlines,[5,0]);assert.deepEqual(result.drc,[61,50]);
assert.deepEqual(result.nativeLines,[37298,37303]);
assert.deepEqual(r.trial.plots,geometry);assert.equal(r.trial.hash,sha(trial));
assert.equal(r.status,'HOLD');assert.equal(r.mode,'trial');
assert.equal(r.trial.ratlines,0);assert.equal(r.trial.drc,50);
assert.equal(r.trial.added,5);assert.equal(r.trial.items.length,5);
const saved=pcb('rebuild'),raw=json('rebuild/repour.json'),isolated=pcb('poured'),last=load('poured');
assert.equal(new Set([a,b,last].map(o=>o.net.value.target.parentProjectUuid).concat(raw.value.target.parentProjectUuid)).size,4);
const final=recheckTerminalPours(trial,b,saved,raw,isolated,last,true);
assert.equal(final.candidateSha256,r.trial.poured.hash);
assert.deepEqual([final.changed,final.outlines,final.ratlines,final.unchangedDRC],[94,94,0,50]);
assert.deepEqual([final.nativeLines,final.matchedLengths,final.pads],[37303,234,6521]);
assert.deepEqual(verifyPlots(first,isolated,last,{...result,candidateSha256:sha(isolated)}),geometry);
assert.deepEqual(r.trial.poured.plots,geometry);
assert.deepEqual(json('poured/verified.json'),{...final,plots:geometry});
console.log(JSON.stringify({status:r.status,source:sha(src),candidate:sha(trial),polygons:geometry.contacts,
 basic:basic.request.jobs.length,withSpacingOnly:noHole.request.jobs.length,withPlots:result.added,
 afterRepour:{outlines:final.outlines,updated:final.changed,matchedLengths:final.matchedLengths},
 ratlines:[...result.ratlines,final.ratlines],drc:[...result.drc,final.unchangedDRC],nativeLines:result.nativeLines,
 top:geometry.top,bottom:geometry.bottom,drills:geometry.drills,pads:geometry.probePads,
 limitation:'公开板受控断线实验。未验证回流、时序、电气、热或制造性能。'},null,2));
