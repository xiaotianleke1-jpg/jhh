#!/usr/bin/env node
import {readFileSync,writeFileSync} from 'node:fs';
import {audit,parseBoard,propose,compare,detour} from './copper.mjs';
import {repair} from './repair.mjs';
import {route,suggest} from './route.mjs';
import {routePads,padInputs} from './pads.mjs';
import {heal} from './heal.mjs';
import {placeRoute,verifyLayout} from './place.mjs';
import {review} from './review.mjs';
import {checkPair,checkFile} from './validate.mjs';
import {nativeAudit,checkRepour,channelRepair} from './native.mjs';
import {pairScan} from './pairs.mjs';
import {tunePairs} from './pair-tune.mjs';
import {pairReview} from './pair-review.mjs';
import {routePair} from './pair-route.mjs';
import {pairWindow} from './pair-window.mjs';
import {recheckRoute} from './pair-recheck.mjs';
import {viaFeedback} from './pair-feedback.mjs';
import {isolatePours} from './pair-pours.mjs';
import {migrateLegacy,recheckLegacy,recheckTuned} from './legacy.mjs';
import {footprintAudit,footprintPage} from './footprint-review.mjs';
import {nativeLengths,probeRequest,reconcileLines,recheckLines} from './native-copper.mjs';
import {padAudit,bindFootprints,recheckBindings,bindingPage} from './pad-proof.mjs';
import {terminalScan,repairTerminals,recheckTerminals,terminalPage,recheckTerminalPours} from './terminals.mjs';
import {routeBus,recheckBus,busPage} from './bus.mjs';
import {camAudit,normalizeRounds,recheckRounds,camPage} from './cam.mjs';
import {laneMap,laneNets,laneAudit,lanePage,tuneLane,recheckLane,estimateDelay} from './lanes.mjs';
import {captureTerminals} from './terminal-capture.mjs';
const read=path=>readFileSync(path,'utf8');
const json=path=>JSON.parse(read(path).replace(/^\uFEFF/,''));
const print=obj=>console.log(JSON.stringify(obj,null,2));
const [cmd,...a]=process.argv.slice(2);
const capture=(prefix,full=true)=>Object.fromEntries(['net','pads','drc','fmt',...(full?['lines','lengths']:[])].map(k=>[k,json(prefix+'-'+k+'.json')]));
const laneData=p=>({...capture(p),bus:json(p+'-bus.json')});
const camData=p=>({...capture(p),cam:json(p+'-cam.json')});
try {
  if(cmd==='lane-map'&&a.length===1){
    print(laneMap(read(a[0])));
  }else if(cmd==='capture-lanes'&&a.length===4){
    print(captureTerminals(a[0],a[1],a[2],undefined,laneNets(json(a[3]))));process.exitCode=2;
  }else if(cmd==='lane-scan'&&[3,4].includes(a.length)){
    const [file,prefix,config,page]=a,src=read(file);
    const report=laneAudit(src,laneData(prefix),json(config));
    if(page&&!page.endsWith('.html'))throw Error('需要新的 HTML 文件');
    if(page)writeFileSync(page,lanePage(src,report),{flag:'wx'});
    print(report);process.exitCode=2;
  }else if(cmd==='lane-delay'&&a.length===4){
    print(estimateDelay(laneAudit(read(a[0]),laneData(a[1]),json(a[2])),json(a[3])));process.exitCode=2;
  }else if(cmd==='tune-lane'&&[5,6].includes(a.length)){
    const [file,prefix,config,request,out,page]=a;
    if(out!=='-'&&!out.endsWith('.candidate.epcb2'))throw Error('需要新的 .candidate.epcb2 文件');
    if(page&&!page.endsWith('.html'))throw Error('需要新的 HTML 文件');
    const src=read(file),data=laneData(prefix),map=json(config),req=json(request);
    const {candidate,report}=tuneLane(src,data,map,req);
    if(page)writeFileSync(page,lanePage(src,laneAudit(src,data,map),candidate,req,report),{flag:'wx'});
    if(out!=='-')writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:out!=='-'});process.exitCode=2;
  }else if(cmd==='recheck-lane'&&[10,11].includes(a.length)){
    const [file,prefix,config,request,out,trial,saved,repour,isolated,last,page]=a;
    if(page&&!page.endsWith('.html'))throw Error('需要新的 HTML 文件');
    const src=read(file),data=laneData(prefix),map=json(config),req=json(request),candidate=read(out);
    const report=recheckLane(src,data,map,req,candidate,laneData(trial),read(saved),json(repour),read(isolated),laneData(last));
    if(page)writeFileSync(page,lanePage(src,laneAudit(src,data,map),candidate,req,report),{flag:'wx'});
    print(report);process.exitCode=2;
  }else if(cmd==='capture-cam'&&a.length===3){
    print(captureTerminals(...a,undefined,undefined,true));process.exitCode=2;
  }else if(cmd==='cam-audit'&&[2,3].includes(a.length)){
    const [file,prefix,page]=a;
    if(page&&!page.endsWith('.html'))throw Error('需要新的 HTML 文件');
    const src=read(file),data=camData(prefix),report=camAudit(src,data);
    if(page)writeFileSync(page,camPage(src,data,report),{flag:'wx'});
    print(report);process.exitCode=2;
  }else if(cmd==='normalize-rounds'&&a.length===4){
    const [file,prefix,req,out]=a;
    if(!out.endsWith('.candidate.epcb2'))throw Error('需要新的 .candidate.epcb2 文件');
    const {candidate,report}=normalizeRounds(read(file),camData(prefix),json(req));
    writeFileSync(out,candidate,{flag:'wx'});print(report);process.exitCode=2;
  }else if(cmd==='recheck-rounds'&&a.length===5){
    const [file,prefix,req,next,last]=a;
    print(recheckRounds(read(file),camData(prefix),json(req),read(next),camData(last)));process.exitCode=2;
  }else if(cmd==='capture-bus'&&a.length===4){
    print(captureTerminals(a[0],a[1],a[2],undefined,json(a[3]).jobs.map(j=>j.net)));process.exitCode=2;
  }else if(cmd==='route-bus'&&[3,4,5].includes(a.length)){
    const [file,prefix,request,dest,page]=a,out=dest==='-'?null:dest;
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('需要新的 .candidate.epcb2 文件');
    if(page&&!page.endsWith('.html'))throw Error('需要新 HTML 文件');
    const req=json(request),{candidate,report}=routeBus(read(file),capture(prefix),req);
    if(page)writeFileSync(page,busPage(candidate,req,report),{flag:'wx'});
    if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:!!out});process.exitCode=2;
  }else if(cmd==='recheck-bus'&&[9,10].includes(a.length)){
    const [file,first,request,trial,second,saved,repour,isolated,last,page]=a;
    if(page&&!page.endsWith('.html'))throw Error('需要新 HTML 文件');
    const full=p=>({...capture(p),bus:json(p+'-bus.json')});
    const req=json(request),candidate=read(trial);
    const report=recheckBus(read(file),capture(first),req,candidate,full(second),read(saved),json(repour),read(isolated),full(last));
    if(page)writeFileSync(page,busPage(candidate,req,report),{flag:'wx'});
    print(report);process.exitCode=2;
  }else if(cmd==='capture-terminals'&&a.length===3){
    print(captureTerminals(...a));process.exitCode=2;
  }else if(cmd==='terminal-scan'&&a.length===2){
    print(terminalScan(read(a[0]),capture(a[1],false)));process.exitCode=2;
  }else if(cmd==='repair-terminals'&&[3,4,5].includes(a.length)){
    const [file,prefix,request,dest,page]=a;
    const out=dest==='-'?null:dest;
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('请提供新的 .candidate.epcb2 文件');
    if(page&&!page.endsWith('.html'))throw Error('需要新 HTML 文件');
    const src=read(file),data=capture(prefix),req=json(request);
    const {candidate,report}=repairTerminals(src,data,req);
    if(page)writeFileSync(page,terminalPage(src,data,req,report),{flag:'wx'});
    if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:!!out});process.exitCode=2;
  }else if(cmd==='recheck-terminals'&&[5,6].includes(a.length)){
    const [file,first,request,trial,last,page]=a;
    if(page&&!page.endsWith('.html'))throw Error('需要新 HTML 文件');
    const src=read(file),data=capture(first),req=json(request);
    const report=recheckTerminals(src,data,req,read(trial),capture(last));
    if(page)writeFileSync(page,terminalPage(src,data,req,report),{flag:'wx'});
    print(report);process.exitCode=2;
  }else if(cmd==='recheck-terminal-pours'&&(a.length===6||a.length===7&&a[6]==='--preserve-unused')){
    const [file,first,saved,repour,isolated,last]=a;
    print(recheckTerminalPours(read(file),capture(first),read(saved),json(repour),read(isolated),capture(last),a.length===7));
    process.exitCode=2;
  }else if(cmd==='pad-audit'&&a.length===3){
    print(padAudit(read(a[0]),json(a[1]),json(a[2])));process.exitCode=2;
  }else if(cmd==='bind-footprints'&&[4,5].includes(a.length)){
    const [file,hash,net,pads,out]=a;
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('请提供新的 .candidate.epcb2 文件');
    const {candidate,report}=bindFootprints(read(file),json(net),json(pads),hash);
    if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:!!out});process.exitCode=2;
  }else if(cmd==='recheck-bindings'&&[5,6].includes(a.length)){
    const [file,hash,first,trial,last,out]=a;
    if(out&&!out.endsWith('.html'))throw Error('请提供新的 HTML 文件');
    const load=prefix=>Object.fromEntries(['net','pads','drc','fmt'].map(k=>[k,json(prefix+'-'+k+'.json')]));
    const candidate=read(trial),after=load(last);
    const report=recheckBindings(read(file),hash,load(first),candidate,after);
    if(out)writeFileSync(out,bindingPage(candidate,after.net,after.pads,report),{flag:'wx'});
    print(report);process.exitCode=2;
  }else if(cmd==='pair-lengths'&&a.length===2){
    print(nativeLengths(parseBoard(read(a[0])),json(a[1])));process.exitCode=2;
  }else if(cmd==='probe-lines'&&a.length===4){
    const [file,ids,hash,out]=a;
    if(!out.endsWith('.request.json'))throw Error('需要新的 .request.json 文件');
    const probe=probeRequest(read(file),json(ids),hash);
    writeFileSync(out,JSON.stringify(probe),{flag:'wx'});
    print({source:hash,missing:probe.check.length,out});process.exitCode=2;
  }else if(cmd==='reconcile-lines'&&[5,6].includes(a.length)){
    const [file,hash,lines,lengths,drc,out]=a;
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('需要新的 .candidate.epcb2 文件');
    const {candidate,report}=reconcileLines(read(file),hash,json(lines),json(lengths),json(drc));
    if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:!!out});process.exitCode=2;
  }else if(cmd==='recheck-lines'&&[5,6].includes(a.length)){
    const [file,hash,first,trial,last,out]=a;
    if(out&&!out.endsWith('.html'))throw Error('需要新的 .html 文件');
    const load=prefix=>Object.fromEntries(['lines','lengths','drc','nets','format'].map(k=>[k,json(prefix+'-'+k+'.json')]));
    const source=read(file),candidate=read(trial),report=recheckLines(source,hash,load(first),candidate,load(last));
    if(out){
      const board=parseBoard(source);
      writeFileSync(out,pairReview(board,pairScan(board),parseBoard(candidate)),{flag:'wx'});
    }
    print(report);process.exitCode=2;
  }else if(cmd==='footprints'&&[3,4].includes(a.length)){
    const [file,net,drc,out]=a;
    if(out&&!out.endsWith('.html'))throw Error('需要新的 .html 文件');
    const report=footprintAudit(read(file),json(net),json(drc));
    if(out)writeFileSync(out,footprintPage(report),{flag:'wx'});
    print(report);process.exitCode=2;
  }else if(cmd==='migrate-legacy'&&[4,5].includes(a.length)){
    const [file,fmt,net,hash,out]=a;
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('需要新的 .candidate.epcb2 文件');
    const {candidate,report}=migrateLegacy(read(file),json(fmt),json(net),hash);
    if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:!!out});process.exitCode=2;
  }else if(['recheck-legacy','recheck-tuned'].includes(cmd)&&a.length===9){
    const [file,fmt,net,drc,hash,trial,fmt2,net2,drc2]=a;
    const tuned=cmd==='recheck-tuned';
    print((tuned?recheckTuned:recheckLegacy)(read(file),json(fmt),json(net),json(drc),tuned?json(hash):hash,read(trial),json(fmt2),json(net2),json(drc2)));
    process.exitCode=2;
  }else if(cmd==='pairs'&&[1,2,3].includes(a.length)){
    const board=parseBoard(read(a[0])),result=pairScan(board,a[1]?json(a[1]):{});
    if(a[2]){
      if(!a[2].endsWith('.html'))throw Error('请指定新的 .html 文件');
      writeFileSync(a[2],pairReview(board,result),{flag:'wx'});
    }
    print(result);
    if(result.status!=='GEOMETRY_ONLY')process.exitCode=2;
  }else if(cmd==='isolate-pours'&&(a.length===4||a.length===5&&a[4]==='--preserve-unused')){
    const [file,saved,probe,out]=a;
    if(!out.endsWith('.candidate.epcb2'))throw Error('需要新的 .candidate.epcb2 文件');
    const {candidate,report}=isolatePours(read(file),read(saved),json(probe),a[4]==='--preserve-unused');
    writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:true});process.exitCode=2;
  }else if(cmd==='refine-pair'&&a.length===5){
    const [source,task,trial,drc,out]=a;
    if(!out.endsWith('.request.json'))throw Error('请指定新的 .request.json 文件');
    const {request,report}=viaFeedback(read(source),json(task),read(trial),json(drc));
    writeFileSync(out,JSON.stringify(request,null,2),{flag:'wx'});
    print({...report,out});
    process.exitCode=2;
  }else if(cmd==='recheck-pair'&&a.length===5){
    const [source,task,trial,base,final]=a;
    print(recheckRoute(read(source),json(task),read(trial),json(base),json(final)));
    process.exitCode=2;
  }else if(cmd==='route-pair'&&[2,3,4].includes(a.length)){
    const [source,task,out,view]=a;
    if(out&&!out.endsWith('.candidate.epcb2')||view&&!view.endsWith('.html'))throw Error('请使用新 .candidate.epcb2 和 .html 路径');
    const text=read(source),request=json(task),{candidate,report}=routePair(text,request);
    if(out&&candidate)writeFileSync(out,candidate,{flag:'wx'});
    if(view)writeFileSync(view,pairWindow(parseBoard(text),request,report),{flag:'wx'});
    print({...report,written:!!(candidate&&out)});
    process.exitCode=2;
  }else if(cmd==='tune-pairs'&&[3,4,5].includes(a.length)){
    const [source,drc,req,out,view]=a;
    if(view&&!view.endsWith('.html'))throw Error('请指定新的 .html 文件');
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('请指定新的 .candidate.epcb2 文件');
    const text=read(source);
    const {candidate,report}=tunePairs(text,json(drc),json(req));
    if(out)writeFileSync(out,candidate,{flag:'wx'});
    if(view){
      const board=parseBoard(text);
      writeFileSync(view,pairReview(board,pairScan(board),parseBoard(candidate)),{flag:'wx'});
    }
    print({...report,written:!!out});
    process.exitCode=2;
  }else if(cmd==='scan'&&[1,2].includes(a.length)){
    const report=audit(parseBoard(read(a[0])),a[1]?json(a[1]):{});
    print(report);
    if(report.issues.length||report.ignored.length) process.exitCode=2;
  }else if(cmd==='suggest'&&a.length>=3){
    const result=suggest(read(a[0]),json(a[1]),a.slice(2));
    print(result);
    if(result.refused.length)process.exitCode=2;
  }else if(cmd==='native-audit'&&a.length===3){
    const result=nativeAudit(read(a[0]),json(a[1]),json(a[2]));
    print(result);
    if(result.status==='HOLD')process.exitCode=2;
  }else if(cmd==='fix-channels'&&[4,5].includes(a.length)){
    const [board,pair,drc,digest,out]=a;
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('请指定新的 .candidate.epcb2 文件');
    const {candidate,report}=channelRepair(read(board),json(pair),json(drc),digest);
    if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:!!out});
  }else if(cmd==='check-repour'&&a.length===2){
    const result=checkRepour(read(a[0]),read(a[1]));
    print(result);
    if(result.status==='HOLD')process.exitCode=2;
  }else if(cmd==='validate'&&a.length===2){
    const result=checkPair(...a);
    print(result);
    if(result.status==='HOLD')process.exitCode=2;
  }else if(cmd==='review-layout'&&[6,9].includes(a.length)){
    const [file,task,initial,log,trial,out,saved,lists,drc]=a;
    if(!out.endsWith('.html'))throw Error('请指定新的 .html 文件');
    const source=read(file),report=json(log),raw=read(trial),final=saved?read(saved):undefined;
    const layout=verifyLayout(source,json(task),json(initial),report,raw,final);
    const evidence=saved?{host:nativeAudit(final,json(lists),json(drc)),format:checkFile(saved)}:undefined;
    writeFileSync(out,review(source,report.rules,final??raw,evidence,undefined,layout),{flag:'wx'});
    print({status:'REVIEW_ONLY',out,quality:layout.quality});
  }else if(cmd==='review'&&[3,4,6].includes(a.length)){
    const [source,rules,out,trial,pair,drc]=a;
    if(!out.endsWith('.html'))throw Error('请指定新的 .html 文件');
    const candidate=trial?read(trial):undefined;
    const evidence=pair?{host:nativeAudit(candidate,json(pair),json(drc)),format:checkFile(trial)}:undefined;
    writeFileSync(out,review(read(source),json(rules),candidate,evidence),{flag:'wx'});
    print({status:'REVIEW_ONLY',out});
  }else if(cmd==='plan-heal'&&a.length===5){
    const [file,ruleFile,jobs,pair,out]=a,source=read(file),request=json(jobs);
    if(!out.endsWith('.html')||request.allowRebuild?.length)throw Error('请使用新 .html 路径和未授权的任务');
    const {report}=heal(source,json(ruleFile),request,json(pair));
    if(report.reason&&!report.needed.length)throw Error(report.reason);
    const plan={request,plans:report.plans,bridges:report.bridges.map(t=>t.net)};
    writeFileSync(out,review(source,report.rules,undefined,undefined,plan),{flag:'wx'});
    print({status:'REVIEW_ONLY',out,bridges:plan.bridges,needed:report.needed});
  }else if(['heal','place-route'].includes(cmd)&&[4,5].includes(a.length)){
    const [file,ruleFile,jobs,pair,out]=a;
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('请指定新的 .candidate.epcb2 文件');
    const execute=cmd==='heal'?heal:placeRoute;
    const {candidate,report}=execute(read(file),json(ruleFile),json(jobs),json(pair));
    if(!candidate)process.exitCode=2;
    else if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,written:!!candidate&&!!out});
  }else if(cmd==='route-netlist'&&[4,5].includes(a.length)){
    const [file,ruleFile,jobs,pair,out]=a,source=read(file);
    if(out&&!out.endsWith('.candidate.epcb2'))throw Error('请指定新的 .candidate.epcb2 文件');
    const {rules,req}=padInputs(source,json(ruleFile),json(jobs),json(pair));
    const {candidate,report}=routePads(source,rules,req);
    if(!candidate)process.exitCode=2;
    else if(out)writeFileSync(out,candidate,{flag:'wx'});
    print({...report,rules,written:!!candidate&&!!out});
  }else if(['repair','route','route-pads'].includes(cmd)&&[3,4].includes(a.length)){
    const [source,rules,request,output]=a;
    const run={'route-pads':routePads,repair,route}[cmd];
    const {candidate,report}=run(read(source),json(rules),json(request));
    if(!candidate)process.exitCode=2;
    else if(output){
      if(!output.endsWith('.candidate.epcb2'))throw Error('输出名应以 .candidate.epcb2 结尾');
      writeFileSync(output,candidate,{flag:'wx'});
      report.written=true;
    }
    print(report);
  }else if(['fix','detour'].includes(cmd)&&a.length===4){
    const [source,rules,request,output]=a;
    if(!output.endsWith('.candidate.epcb2'))throw Error('输出名应以 .candidate.epcb2 结尾，放在未同步的独立目录');
    const {candidate,report}=(cmd==='fix'?propose:detour)(read(source),json(rules),json(request));
    writeFileSync(output,candidate,{flag:'wx'});
    print(report);
  }else if(cmd==='compare'&&a.length>=4){
    const [base,candidate,rules,...nets]=a;
    const r=compare(read(base),read(candidate),json(rules),nets);
    print(r);
    if(r.status==='HOLD')process.exitCode=2;
  }else{
    console.log('routemind.mjs route-pair board.epcb2 request.json [out.candidate.epcb2 [out.html]]');
    console.log('routemind.mjs recheck-pair board.epcb2 request.json out.candidate.epcb2 before.json after.json');
    console.log('routemind.mjs refine-pair board.epcb2 request.json first.candidate.epcb2 first-drc.json next.request.json');
    console.log('routemind.mjs isolate-pours before.epcb2 saved.epcb2 repour.json next.candidate.epcb2 [--preserve-unused]');
    console.log('routemind.mjs pairs board.epcb2 [limits.json [out.html]]\nroutemind.mjs tune-pairs board.epcb2 drc.json request.json [out.candidate.epcb2 [out.html]]');
    console.log('routemind.mjs scan board.epcb2 [rules.json]\nroutemind.mjs fix board.epcb2 rules.json request.json out.candidate.epcb2\nroutemind.mjs compare baseline.epcb2 candidate.epcb2 rules.json NET [NET ...]');
    console.log('routemind.mjs detour board.epcb2 rules.json request.json out.candidate.epcb2');
    console.log('routemind.mjs repair board.epcb2 rules.json scope.json [out.candidate.epcb2]');
    console.log('routemind.mjs route board.epcb2 rules.json windows.json [out.candidate.epcb2]');
    console.log('routemind.mjs route-pads board.epcb2 rules.json pads.json [out.candidate.epcb2]');
    console.log('routemind.mjs route-netlist board.epcb2 rules.json jobs.json netlists.json [out.candidate.epcb2]');
    console.log('routemind.mjs heal board.epcb2 rules.json jobs.json netlists.json [out.candidate.epcb2]');
    console.log('routemind.mjs place-route board.epcb2 rules.json jobs.json netlists.json [out.candidate.epcb2]');
    console.log('routemind.mjs review-layout board.epcb2 jobs.json netlists.json report.json out.candidate.epcb2 review.html [saved.epcb2 fresh-netlists.json inspect.json]');
    console.log('routemind.mjs plan-heal board.epcb2 rules.json jobs.json netlists.json out.html');
    console.log('routemind.mjs review board.epcb2 rules.json out.html [candidate.epcb2 [netlists.json inspect.json]]');
    console.log('routemind.mjs validate board.epcb2 candidate.epcb2');
    console.log('routemind.mjs native-audit board.epcb2 netlists.json inspect.json');
    console.log('routemind.mjs migrate-legacy board.epcb2 format.json pcb-net.json sha256 [out.candidate.epcb2]');
    console.log('routemind.mjs footprints board.epcb2 pcb-net.json inspect.json [out.html]');
    console.log('routemind.mjs pair-lengths board.epcb2 lengths.json');
    console.log('routemind.mjs lane-map board.epcb2');
    console.log('routemind.mjs capture-lanes session-id board.epcb2 prefix map.json');
    console.log('routemind.mjs lane-scan board.epcb2 prefix map.json [review.html]');
    console.log('routemind.mjs lane-delay board.epcb2 prefix map.json model.json');
    console.log('routemind.mjs tune-lane board.epcb2 prefix map.json request.json out.candidate.epcb2|- [review.html]');
    console.log('routemind.mjs recheck-lane board.epcb2 prefix map.json request.json candidate.epcb2 trial-prefix saved.epcb2 repour.json isolated.epcb2 final-prefix [review.html]');
    console.log('routemind.mjs capture-cam session-id board.epcb2 prefix');
    console.log('routemind.mjs cam-audit board.epcb2 prefix [review.html]');
    console.log('routemind.mjs normalize-rounds board.epcb2 prefix request.json out.candidate.epcb2');
    console.log('routemind.mjs recheck-rounds board.epcb2 prefix request.json out.candidate.epcb2 final-prefix');
    console.log('routemind.mjs route-bus board.epcb2 prefix request.json [out.candidate.epcb2|-] [review.html]');
    console.log('routemind.mjs capture-bus session-id board.epcb2 prefix route-report.json');
    console.log('routemind.mjs recheck-bus board.epcb2 prefix request.json candidate.epcb2 trial-prefix saved.epcb2 repour.json isolated.epcb2 final-prefix [review.html]');
    console.log('routemind.mjs capture-terminals session-id board.epcb2 prefix');
    console.log('routemind.mjs terminal-scan board.epcb2 prefix');
    console.log('routemind.mjs repair-terminals board.epcb2 prefix request.json [out.candidate.epcb2|-] [review.html]');
    console.log('routemind.mjs recheck-terminals board.epcb2 prefix request.json out.candidate.epcb2 after-prefix [review.html]');
    console.log('routemind.mjs recheck-terminal-pours board.epcb2 prefix saved.epcb2 repour.json isolated.epcb2 after-prefix [--preserve-unused]');
    console.log('routemind.mjs pad-audit board.epcb2 net.json pads.json');
    console.log('routemind.mjs bind-footprints board.epcb2 sha256 net.json pads.json [out.candidate.epcb2]');
    console.log('routemind.mjs recheck-bindings board.epcb2 sha256 before-prefix out.candidate.epcb2 after-prefix [review.html]');
    console.log('routemind.mjs probe-lines board.epcb2 ids.json sha256 out.request.json');
    console.log('routemind.mjs reconcile-lines board.epcb2 sha256 lines.json lengths.json inspect.json [out.candidate.epcb2]');
    console.log('routemind.mjs recheck-lines board.epcb2 sha256 before-prefix out.candidate.epcb2 after-prefix [review.html]');
    console.log('routemind.mjs recheck-tuned board.epcb2 format.json pcb-net.json inspect.json request.json out.candidate.epcb2 new-format.json new-net.json new-inspect.json');
    console.log('routemind.mjs recheck-legacy board.epcb2 format.json pcb-net.json inspect.json sha256 out.candidate.epcb2 new-format.json new-net.json new-inspect.json');
    console.log('routemind.mjs fix-channels board.epcb2 netlists.json inspect.json sha256 [out.candidate.epcb2]');
    console.log('routemind.mjs check-repour before.epcb2 after.epcb2');
    console.log('routemind.mjs suggest board.epcb2 rules.json NET [NET ...]');
    if(!['--help','-h'].includes(cmd))process.exitCode=1;
  }
}catch(e){
  console.error(JSON.stringify({status:'REFUSED',message:e.message}));
  process.exitCode=1;
}
