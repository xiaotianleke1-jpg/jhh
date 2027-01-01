// Single-board local workflow. A trial is never copied back to the source.
import {readFileSync} from 'node:fs';
import {bundledSolver} from '../../../solver/bundled.mjs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {project,workspace,inspectCopy,repourCopy,routeBlankCopy,routeMatrixCopy,write,json} from './agent-host.mjs';
import {fullPlan,fullPage,adoptMatrix,verifyFull} from './matrix-board.mjs';
import {holePlan,holePage,verifyHoles} from './hole-detour.mjs';
import {blankPlan,selectBlank,adoptTracks,verifyBlank,blankPage} from './blank.mjs';
import {guideSource,verifyGuide} from './blank-guide.mjs';
import {spacingPlan,chooseSpacing,verifySpacing,spacingPage,verifiedCopperSnapshot} from './stitch-spacing.mjs';
import {nestedNets,nestedPlan,nestedPage,chooseNested,verifyNested} from './nested-drills.mjs';
import {lockedOptions,fieldOptions,contactNets,chooseLocked,verifyLocked as verifyLockedTrial,lockedPage} from './locked-options.mjs';
import {trackEndPlan,chooseEnd,splitEndRequest,checkEndTrial,trackEndPage} from './track-ends.mjs';
import {referenceReport,referencePage} from './reference-view.mjs';
import {innerPlan,checkInnerTicket,innerPage,verifyInner,innerPairPlan,verifyInnerPair,checkPairTicket} from './inner-bank.mjs';
import {requestTable} from './inner-pair.mjs';
import {pairPages} from './inner-pair-view.mjs';
import {routingStack} from './layer-stack.mjs';
import {detourPage,detourSummary} from './inner-detour.mjs';
import {startProgress,progressCss,progressPanel,steps as innerSteps} from './inner-progress.mjs';
import {arrayPlan,arrayPage,verifyArray} from './pad-array.mjs';
import {pinlessCheck} from './schematic.mjs';
import {markerCandidate,markerPlan,markerProbe,verifyMarker,markerPage} from './marker.mjs';
import {repourOpenArray} from './agent-host.mjs';
import {isolateOpenArray,sameOpenArray} from './pair-pours.mjs';
import {repourOpenByte} from './agent-host.mjs';
import {isolateOpenByte} from './pair-pours.mjs';
import {boardReport,boardEvidencePage} from './board-evidence.mjs';
import {guardedInput} from './blank-obstacles.mjs';
import {runDraft,chooseStep,holeState} from './draft.mjs';
import {isolatePours} from './pair-pours.mjs';
import {recheckTerminalPours,suggestTerminals,terminalPage,repairTerminals,recheckTerminals} from './terminals.mjs';
import {plotEvidence,verifyPlots} from './terminal-plots.mjs';
import {camAudit,camPage,normalizeRounds,recheckRounds} from './cam.mjs';
import {mountPlan,mountPreview,mountPage,verifyMount} from './mounting.mjs';
import {senseAudit,sensePage} from './sense.mjs';
import {linkPage} from './sense-link.mjs';
import {groundPage} from './ground-source.mjs';
import {groundPlan,groundReview} from './ground-symbols.mjs';
import {tiePlan,tiePage,checkTieRebuild} from './ties.mjs';
import {numberedPlan,verifyNumbered,contactPage} from './numbered-links.mjs';
import {headerPlan} from './header-plan.mjs';
import {headerMirror,compareFormats} from './footprint-pages.mjs';
import {inspectLibraryPages} from './agent-host.mjs';
import {emptyPlan,emptyPage} from './empty-pads.mjs';
import {aliasPlan,aliasPage,verifyAliases} from './auto-nets.mjs';
import {cornerPlan} from './corners.mjs';
import {cornerPage} from './corner-page.mjs';
import {verifyCorners,verifyChains,verifyLinked} from './corner-check.mjs';
import {linkedPlan} from './linked.mjs';
import {linkedPage} from './linked-page.mjs';
import {chainPlan} from './chains.mjs';
import {chainPage} from './chain-page.mjs';
import {verifyHeaders} from './header-verify.mjs';
import {laneMap,laneNets,laneAudit,lanePage} from './lanes.mjs';
import {inspected,formatData} from './legacy.mjs';
import {identifyBuses,planBundle,verifyBundle} from './bus-agent.mjs';
import {busPage} from './bus.mjs';
import {pairScan} from './pairs.mjs';
import {sha,parseBoard} from './copper.mjs';
import {isDeepStrictEqual as equal} from 'node:util';
import {identityPlan,verifyIdentity,identityPage} from './identifiers.mjs';
import {schematicCheck,channelPlan,verifyChannels,checkLink,schematicPage,pinReview} from './schematic.mjs';
import {viaOptions,movePage,planMoves} from './via-move.mjs';
import {escapeOptions,escapePage,verifyEscapes} from './fanout.mjs';
import {verifyMoves,verifyTrees} from './via-verify.mjs';
import {viaProbeNets,packagePlan,packagePage,verifyPackage} from './package-links.mjs';
import {floatingPlan,verifyFloating} from './floating-vias.mjs';
import {lockPlan,verifyLocked,lockPage} from './lock-vias.mjs';
import {wireOptions,wirePlan,verifySignals} from './wire-signals.mjs';
import {seriesOptions,seriesPlan,checkRow,verifySeries,seriesPage} from './series-bank.mjs';
import {chipPlan,chipPage,verifyChip} from './chip-recovery.mjs';
import {reviewCopper,planePlan,verifyPlane} from './plane.mjs';
import {copperPage} from './copper-page.mjs';
import {treeOptions,treePlan,treePage} from './tree-route.mjs';
import {drillPlan,verifyDrills,drillAudit,drillPage} from './drill-audit.mjs';
import {padPlan,verifyPads,verifyPadPours} from './pad-restore.mjs';

const check=(v,m)=>{if(!v)throw Error(m)};
const message=e=>String(e.message).slice(0,320);
export function dashboard(report){
 const payload=JSON.stringify(report).replaceAll('<','\\u003c');
 return readFileSync(new URL('./agent.html',import.meta.url),'utf8')
  .replace('/*STAGE_CSS*/',report.resume?progressCss:'').replace('<!--RECOVERY-->',()=>progressPanel(report))
  .replace('/*REPORT*/',()=>payload);
}
function summarize(drc,b){
 const target=drc.value.target;
 check(target.uuid===b.uuid&&target.documentType===3,'板图与检查结果不一致');
 const {rows,rats}=inspected(drc,target);
 return {drc:rows.length,ratlines:rats.length,
  errors:rows.map(e=>({type:e.errorType,kind:e.errorObjType,layer:e.layer,rule:e.ruleName,
   objects:[e.net,e.obj1?.suffix,e.obj2?.suffix].filter(Boolean).join(' · ')||e.objs?.join(' · '),
   measured:e.explanation.param?.minDistance??e.explanation.param?.width,required:e.explanation.param?.shouldBe})),
  opens:rats.map(r=>({net:r.net,from:r.startId,to:r.endId,length:r.length}))};
}
export function runAgent(input,options={}){
 if(options.lengthTargets!==undefined)check(options.lengthTargets&&typeof options.lengthTargets==='object'&&
  !options.request&&!options.draft&&!options.trial&&!options.repour&&!options.spaceStitches&&!options.routeBlank&&
  !options.constraints&&!options.connectOnly&&!options.solver,'--length-targets 仅用于预览全通道的指定平面长度');
 if(options.referenceLayer!==undefined)check(Number.isInteger(options.referenceLayer)&&
  options.referenceLayer>=15&&options.referenceLayer<=22&&!options.request&&!options.draft&&!options.trial&&
  !options.repour&&!options.spaceStitches&&!options.routeBlank&&!options.constraints&&!options.connectOnly&&!options.solver,
  '--reference-layer 仅用于预览内存补线，需指定相邻内层 ID');
 const doNested=options.request?.action==='review-nested-drills';
 if(doNested){
  const q=options.request;
  check(options.repour&&!options.draft&&!options.draftStep&&!options.trial&&!options.spaceStitches&&
   !options.routeBlank&&!options.constraints&&!options.connectOnly&&q.copyOnly===true&&q.confirmLocked===true&&
   q.confirmFewerDrills===true&&q.reviewPads===true&&Array.isArray(q.items)&&q.items.length>0,
   '焊盘内重叠孔须确认锁定、减少钻孔和保留器件焊盘，仅在副本中单独配合 --repour');
 }
 if(options.request?.action==='repair-hole-tracks')check(!options.draft&&!options.trial&&!options.spaceStitches&&
  !options.routeBlank&&!options.constraints&&!options.connectOnly&&options.repour&&options.request.copyOnly===true&&
  options.request.confirmEndpoints===true&&options.request.reviewPours===true,'定位孔改道需核对端点，并允许在副本上重铺');
 if(options.request?.action==='route-matrix-board')check(!options.draft&&!options.trial&&!options.spaceStitches&&
  !options.routeBlank&&!options.constraints&&!options.connectOnly&&options.request.copyOnly===true&&
  options.request.confirmPlacement===true&&options.request.reviewPower===true,'整板试布须单独确认布局与供电复核，仅修改副本');
 if(options.request?.action==='link-marker')check(!options.repour&&!options.draft&&!options.trial&&!options.spaceStitches&&
  !options.routeBlank&&!options.constraints&&!options.connectOnly&&options.request.copyOnly===true&&options.request.confirmMarker===true&&
  options.request.confirmBOM===true&&options.request.confirmFormat===true,'标记关联须单独确认图符、BOM 和格式，仅可在副本上执行且不要重铺');
 if(options.request?.action==='route-pad-array')check(options.repour&&!options.draft&&!options.trial&&!options.spaceStitches&&
  !options.routeBlank&&!options.constraints&&!options.connectOnly&&options.request.acceptExisting===true&&
  options.request.copyOnly===true&&(!options.request.matrix||options.request.acceptVias===true),
  '焊盘阵列布线需核对原有报错，跨层时须确认新增过孔，仅支持在副本内单独配合 --repour');
 if(options.request?.action==='route-inner-pair'){
  check(options.repour&&!options.draft&&!options.trial&&!options.spaceStitches&&!options.routeBlank&&
   !options.constraints&&!options.connectOnly&&!options.solver,'联合内存补线须单独使用 --repour，并只修改副本');
  requestTable(options.request);
 }
 if(options.request?.action==='route-inner-bank')check(options.repour&&!options.draft&&!options.trial&&!options.spaceStitches&&
  !options.routeBlank&&!options.constraints&&!options.connectOnly&&options.request.confirmFixedEndpoints===true&&
  options.request.acknowledgeTiming===true,'内层整组布线须确认固定端点和长度依据，并单独使用 --repour');
 if(options.request?.action==='review-track-end')check(options.repour&&!options.draft&&!options.trial&&!options.spaceStitches&&
  !options.routeBlank&&!options.constraints&&!options.connectOnly&&options.request.confirmLockedEnd===true&&
  options.request.acceptPairReview===true,'须确认锁定走线、成对网络和 --repour 重铺');
 if(options.request?.action==='review-locked-vias')check(options.repour&&!options.draft&&!options.trial&&
  !options.spaceStitches&&!options.routeBlank&&!options.constraints&&!options.connectOnly&&
  options.request.copyOnly===true&&options.request.reviewed?.length,'锁定孔请求需逐组核对，只允许在副本中单独配合 --repour 运行');
 if(options.spaceStitches)check(options.repour&&!options.draft&&!options.request&&!options.trial&&
  !options.constraints&&!options.routeBlank,'--space-stitches 需要单独配合 --repour');
 check(!options.connectOnly||options.draft,'--connect-only 需要 --draft');
 if(!options.solver){
  const bundled=bundledSolver();
  if(bundled)options={...options,solver:bundled};
 }
 if(Object.hasOwn(options,'constraints')){
  check(options.constraints&&options.solver&&!options.request&&!options.trial,'布线条件需要指定多层求解器且不能与单次请求混用');
  check(!options.draft||options.connectOnly,'带人工条件的连续试算请加 --connect-only，避免执行其他操作');
 }
 if(options.draft)return runDraft(input,options,runStep);
 return runStep(input,options);
}
function runStep(input,{out,trial=false,request,inspect=inspectCopy,repour=false,rebuild=repourCopy,controlRebuild=repourOpenByte,arrayControl=repourOpenArray,formats=inspectLibraryPages,log=()=>{},connectOnly=false,solver,constraints,routeBlank=false,lengthTargets,referenceLayer,spaceStitches=false,autorouter=routeBlankCopy,matrixRouter=routeMatrixCopy,resume}={},draftStep=false){
 check(!routeBlank||!draftStep&&!trial&&!request&&!constraints&&!repour,'--route-blank 需单独使用');
 check(!repour||trial||request||draftStep||spaceStitches,'重铺需要同时指定试修或请求');
 const {src,b,meta,name,unchanged,schematic}=project(input);
 const multi=solver?createRequire(import.meta.url)('../../../solver/agent-solver.mjs'):null;
 if(constraints)multi.validateConfig(constraints,b.digest);
 check(!request||request.sha256===b.digest,'修复请求与当前板图指纹不符');
 const dir=workspace(out),save=(f,s)=>write(join(dir,f),s);
 log('本地结果目录 '+dir);
 const differential=pairScan(b).pairs;
 const report={status:'HOLD',name,source:b.digest,nets:b.nets.size,pairs:differential.length,
  notes:[],blocked:[],pages:[],actions:[],mode:draftStep?'draft':request?'request':trial?'trial':'inspect'};
 if(resume){
  report.resume={reused:resume.reused,remainingAtStart:innerSteps.length-resume.reused,verified:false};
 }
 if(schematic)report.sheets={folder:schematic.folder,uuid:schematic.uuid,pages:schematic.pages.filter(t=>!t.deleted).length};
 const attempt=(title,fn)=>{
  try{return fn()}catch(e){report.notes.push({title,reason:message(e)})}
 };
 const page=(file,title,html)=>{save(file,html);report.pages.push({file,title})};
 const map=[...b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?attempt('识别内存网络',()=>laneMap(src)):undefined;
 log('读取独立副本，等待嘉立创原生检查');
 const witness=viaProbeNets(b)??(schematic&&b.shapes.some(t=>t.via&&t.net)?
  [b.shapes.find(t=>t.via&&t.net).net]:undefined);
 const aliasRequest=request?.action==='align-auto-nets';
 const cornerRequest=request?.action==='route-corners';
 const chainRequest=request?.action==='route-chains';
 const linkedRequest=request?.action==='route-linked';
 const mayChain=!draftStep&&!request&&schematic&&differential.some(q=>q.legs.every(t=>!t.lines&&!t.vias&&!t.arcs));
 const mayBend=!draftStep&&!request&&schematic&&differential.some(p=>p.legs.every(l=>l.looseEnds?.length===2));
 const emptyRequest=request?.action==='repair-empty-pads';
 const checkUnnumbered=request?.action==='repair-identifiers'&&request.confirmUnnumbered===true;
 const doEnd=request?.action==='review-track-end';
 const doMarker=request?.action==='link-marker';
 const fullRequest=request?.action==='route-matrix-board';
 const mayFull=schematic&&!draftStep&&!trial&&!constraints&&(!request||fullRequest)&&b.nets.size<=321&&
  !b.inventory.LINE&&!b.inventory.VIA&&!b.inventory.POURED&&b.inventory.POUR&&b.inventory.COMPONENT>=17&&
  [...b.layers.values()].some(t=>t==='SIGNAL'||t==='INTERNAL');
 if(fullRequest)check(mayFull,'整板阵列试布需要未布线的多层工程与同板图纸');
 const holeRequest=request?.action==='repair-hole-tracks';
 const mayHoles=schematic&&!draftStep&&!constraints&&!routeBlank&&!spaceStitches&&(!request||holeRequest)&&
  (!trial||repour)&&!b.pairs.length&&b.inventory.POURED&&b.inventory.LINE&&b.nets.size<=321&&b.guards.some(g=>g.id.includes('/'));
 if(holeRequest)check(mayHoles,'需要带原理图和定位孔的已布线工程');
 const fullSheet=mayFull||mayHoles?{...schematic,checkPins:true,compareNets:true}:undefined;
 const mayMark=!draftStep&&!trial&&(!request||doMarker)&&markerCandidate(b,schematic)&&b.nets.size<=321;
 if(doMarker)check(mayMark,'找不到符合条件的标记或原理图');
 const markNets=mayMark?[...b.nets.keys()].filter(Boolean):undefined;
 const markerSheet=s=>({...s,auditPage:s.pages[0].uuid,compareNets:true});
 const doArray=request?.action==='route-pad-array',arrayNets=doArray?[...b.nets.keys()].filter(Boolean):undefined;
 if(doArray)check(schematic&&arrayNets.length&&arrayNets.length<=320,'阵列复核需要同板图纸，最多测量 320 个网络');
 const mirrorRequest=request?.action==='rekey-headers'&&Object.hasOwn(request,'localLibrary');
 const groundRequest=request?.action==='repair-ground-symbols';
 const sheetId=!draftStep&&(groundRequest||!request&&!trial)?groundPage(schematic):undefined;
 const doNested=request?.action==='review-nested-drills';
 if(doNested)check(schematic&&request.sheets===schematic.digest,'重叠孔请求与原理图不符');
 const inspectionNets=fullSheet?[...b.nets.keys()].filter(Boolean):markNets??arrayNets??(map?laneNets(map):witness);
 const doRings=request?.action==='review-locked-vias'&&request.rings===true;
 if(doRings)check(schematic&&request.sheets===schematic.digest,'扩展移孔请求与原理图不符');
 const requestedNets=doRings?contactNets(b,request,inspectionNets):doNested?nestedNets(b,request,inspectionNets):inspectionNets;
 const {data,missing={}}=inspect(join(dir,'source'),meta,src,requestedNets,undefined,true,
  mayMark?markerSheet(schematic):fullSheet?{...fullSheet,groundPage:sheetId}:
  (doNested||doArray||doEnd||request?.action==='review-locked-vias'&&request.field===true)&&schematic?{...schematic,compareNets:true}:sheetId?{...schematic,groundPage:sheetId}:schematic&&(emptyRequest||mirrorRequest||checkUnnumbered||aliasRequest||cornerRequest||mayBend||chainRequest||mayChain||linkedRequest)?{...schematic,checkPins:true}:schematic);
 const formatPair=(next,pages,tag)=>{
  const before=formats(join(dir,'source'),schematic,pages),after=formats(join(dir,tag),next,pages);
  save('source/library-formats.json',before);save(tag+'/library-formats.json',after);
  unchanged();return {before,after};
 };
 unchanged();
 Object.assign(report,summarize(data.drc,b));
 for(const [key,reason] of Object.entries(missing))report.notes.push({title:'未采集 '+key,reason});
 for(const [key,value] of Object.entries(data))save('source/host-'+key+'.json',JSON.stringify(value));
 if(data.fmt)report.format=attempt('格式检查',()=>formatData(src,b,data.fmt).counts);
 let original,channels,padPreview,trees,copper,stitch,signals,packages,lock,series,chip,escapes;
 const full=mayFull&&attempt('整板阵列与引脚复核',()=>fullPlan(src,data,schematic,request));
 const holes=mayHoles&&!report.ratlines&&report.errors.length&&report.errors.every(e=>e.kind==='Slot Region to Track')&&
  attempt('定位孔、原生间距与局部改道',()=>holePlan(src,data,schematic,request));
 if(holes){
  report.nets=holes.a.nets.length;
  report.holeTracks={removed:holes.removed.length,groups:holes.report.groups.length,nets:holes.a.nets.length};
  report.actions.push({type:'repair-hole-tracks',items:holes.report.groups.map(g=>g.net)});
  page('hole-detour.html','逐处核对定位孔间距与局部改道',holePage(holes));
 }else if(full){
  const {parts,nets,groups,holes,count}=full.report;
  const scan=pinlessCheck(src,data,schematic),review=pinReview(scan,data);
  report.nets=nets.length;
  report.schematic=scan.summary;
  report.pinReview=review.counts;
  report.matrixBoard={parts,nets:nets.length,groups:groups.length,holes:holes.length,pads:count,
   logical:full.a.logical.terminals,slots:full.a.retained.slots.map(t=>({label:t.label,count:t.slots.length}))};
  report.actions.push({type:'route-matrix-board',items:nets});
  page('matrix-board.html','整板布线 · 选择阵列孔位与优先网络',fullPage(full));
  page('pinless.html','核对图纸与实体焊盘的初始映射',schematicPage(scan,undefined,review));
 }else if(schematic){
  log('核对原理图页、器件标识、逻辑引脚和 PCB 焊盘');
  original=attempt('原理图与 PCB 对照',()=>schematicCheck(src,data,schematic));
  if(original){
   report.schematic=original.summary;
   if(original.issues.length){
    padPreview=attempt('焊盘网络修正条件',()=>padPlan(src,data,schematic));
    if(padPreview){
     report.actions.push({type:'restore-pads',items:padPreview.request.pins.map(t=>t.label)});
     if(!request)report.notes.push({title:'需要逐脚核对',reason:'在原理图与焊盘对照页确认每个目标网络，导出请求后再试修。'});
    }else report.notes.push({title:'焊盘网络修正已暂停',reason:'请核对原理图、器件属性与焊盘映射的差异。'});
   }
   else if(original.channels.length){
    channels=attempt('通道修正条件',()=>channelPlan(src,data,schematic));
    if(channels){
     save('channels.json',channels.request);
     report.actions.push({type:'channels',items:original.channels.map(c=>c.ref)});
    }
   }
   const viaConflict=report.errors.some(e=>e.type==='Clearance Error in the same footprint'&&e.kind==='SMD Pad to Via');
   if(viaConflict&&!map&&b.rows.some(l=>l.startsWith('{"type":"FOOTPRINT_NET"'))&&(!request||request.action==='restore-via-nets')){
    packages=attempt('封装空网过孔',()=>floatingPlan(src,data,schematic));
    if(packages){
     report.packages=packages.view.summary;
     report.actions.push({type:packages.request.action,items:packages.request.changes.map(t=>t.label)});
     page('package-links.html','核对封装空网过孔',packagePage(packages));
    }
   }
   if(!packages&&!original.issues.length&&!original.channels.length&&data.cam&&viaProbeNets(b)&&!map&&
      (viaConflict||!report.drc&&!report.ratlines)&&(!request||['package-links','lock-board-vias'].includes(request.action))){
    packages=attempt('封装过孔与显示属性',()=>packagePlan(src,data,schematic));
    if(packages){
     const {view:{summary},request:q}=packages;
     report.packages=summary;
     if(summary.changes||summary.fields)report.actions.push({type:q.action,items:q.changes.map(t=>t.label),fields:summary.fields});
     page('package-links.html','核对封装过孔与显示字段',packagePage(packages));
     if(!summary.changes&&summary.references&&summary.references===summary.embedded&&(!request||request.action==='lock-board-vias')){
      lock=attempt('定版副本锁孔',()=>lockPlan(src,data,schematic));
      if(lock){
       report.lockCount=lock.request.links.length;
       report.actions.push({type:lock.request.action,items:lock.request.links.map(t=>t.label)});
       page('lock-vias.html','定版副本 · 把封装孔原位锁在板上',lockPage(lock));
      }
     }
    }
   }
   const pendingNets=[...new Set(report.opens.map(r=>r.net))];
   const hasLeads=b.shapes.some(t=>pendingNets.includes(t.net));
   if(!original.issues.length&&!original.channels.length&&!packages&&data.cam&&data.bus&&hasLeads&&
      report.ratlines>=6&&report.errors.filter(t=>t.type==='Connection Error'&&t.kind==='SMD Pad').length>=6&&
      report.errors.every(t=>['Connection Error','Clearance Error'].includes(t.type))&&(!request||request.action==='restore-chip')){
    log('检查是否有单颗芯片偏移，比较四种朝向与原有线头的匹配度');
    chip=attempt('芯片错位定位',()=>chipPlan(src,data,schematic));
    if(chip){
     const {pose,anchors,crossed}=chip.request;
     report.chip={ref:pose.ref,from:pose.angle,to:pose.target,anchors:anchors.length,crossed:crossed.length};
     report.actions.push({type:'restore-chip',items:[pose.ref]});
     page('chip.html','对照芯片原位置与修复位置',chipPage(chip));
    }
   }
   const pendingRow=!hasLeads&&pendingNets.length>=4&&pendingNets.length<=12&&
    pendingNets.length%2===0&&report.ratlines===2*pendingNets.length&&report.drc===3*pendingNets.length&&
    report.errors.every(e=>e.type==='Connection Error')&&report.errors.filter(e=>e.kind==='TH Pad').length*2===pendingNets.length;
   const pendingSignals=report.ratlines>0&&report.drc>report.ratlines&&report.drc<=96&&pendingNets.length<=6&&
    report.errors.every(e=>e.type==='Connection Error')&&pendingNets.every(net=>
     b.features.filter(f=>f.net===net&&f.kind==='PAD'&&f.layer===1).length>=3&&
     b.shapes.every(t=>t.net!==net||t.via||t.layer===1));
   const intervals=pendingNets.length>=1&&pendingNets.length<=16&&report.ratlines<=48&&
    report.drc===2*report.ratlines&&report.errors.every(e=>e.type==='Connection Error')&&
    pendingNets.every(net=>{
     const count=b.features.filter(t=>t.net===net&&t.kind==='PAD'&&t.layer===1).length;
     const tips=report.opens.filter(r=>r.net===net).flatMap(t=>[t.from,t.to]);
     return count===2||count>=3&&count<=32&&tips.every(id=>b.items.get(id)?.type==='LINE');
    });
   if(intervals&&!multi)report.notes.push({title:'局部断路待修复',reason:'使用带多层求解器的试用包，或用 --solver 指定本地构建的 jhhsolver。'});
   if(!original.issues.length&&!original.channels.length&&data.cam&&
      !chip&&!packages?.view.changes.length&&(pendingRow||pendingSignals||intervals&&multi||b.features.some(f=>f.kind==='FP_VIA')||report.ratlines===1&&report.drc===2)){
    if(report.ratlines===1&&report.drc===2)
     stitch=attempt('地网补孔条件',()=>planePlan(src,data,schematic));
    copper=stitch?.review??attempt('铜层、封装过孔与钻孔',()=>reviewCopper(src,data,schematic));
    if(copper){
     report.copper=copper.report;
     if(pendingRow&&(!request||request.action==='place-series')){
      log('按连接器引脚和固定支路排列板外串联电阻，联合试布两侧信号');
      series=attempt('串联电阻自动布局与布线',()=>seriesOptions(src,data,schematic,copper));
      if(series){
       const {moves}=series.plans[0].request;
       report.seriesCount=series.plans.length;
       report.actions.push({type:'place-series',items:moves.map(t=>t.ref)});
       page('series.html','对照串联电阻布局与布线',seriesPage(series));
      }
     }
     if(intervals&&multi&&!stitch&&(!request||request.engine==='jhh-multi-v2')){
      log('核对铜线分支、原有通孔和断点，联合试算多层网络');
      signals=attempt('多层联合布线',()=>multi.multiOptions(solver,src,data,schematic,copper,request?.config??constraints));
      if(signals){
       const first=signals.plans[0].request;
       report.signalCount=signals.plans.length;
       report.leadCount=first.routes.flatMap(t=>t.preserved??[]).length;
       report.multi={engine:first.engine,failures:signals.failures,manual:!!(constraints||request)};
       report.actions.push({type:'wire-signals',items:first.routes.map(t=>t.net)});
       page('signals.html','多层候选与人工避让',multi.multiPage(signals.plans));
       save('multi-request.json',first);
      }
     }
     if(pendingSignals&&!signals&&!stitch&&!constraints&&(!request||request.action==='wire-signals'&&!request.engine)){
      log('识别未布线的多端信号，核对飞线和焊盘并试算线宽');
      signals=attempt('多端信号自动布线',()=>wireOptions(src,data,schematic,copper,request?.zones,request?request.minimums:[]));
      if(signals){
       report.signalCount=signals.plans.length;
       if(hasLeads)report.leadCount=signals.plans[0].request.routes.flatMap(t=>t.preserved??[]).length;
       report.actions.push({type:'wire-signals',items:signals.plans[0].request.routes.map(t=>t.net)});
       page('signals.html',hasLeads?'保留原线并续布':'从飞线自动布线',treePage(signals));
      }
     }
     if(stitch)report.actions.push({type:'stitch-plane',items:[stitch.request.net,stitch.request.land]});
     page('copper.html',stitch?'查看地网断路和补孔':'查看铜区和封装过孔',copperPage(copper,stitch));
    }
   }
   if(!original.issues.length&&!original.channels.length&&!report.drc&&!report.ratlines){
    const holes=attempt('贴片孔与封装过孔核对',()=>drillAudit(src,data,schematic));
    if(holes){
     const pads=holes.groups.flatMap(t=>t.pads);
     report.drills={count:holes.total,embedded:holes.embedded.length,touch:holes.onPad.length,edges:holes.onPad.filter(v=>v.marginMil<0).length,
      definitions:pads.length,instances:pads.flatMap(t=>t.instances).length,viaFindings:holes.viaFindings};
     if(pads.length)report.actions.push({type:'smd-holes',items:holes.groups.flatMap(t=>t.refs)});
     page('drills.html','核对贴片焊盘与过孔',drillPage(holes));
     if(!pads.length&&holes.onPad.length){
      const options=attempt('局部移孔方案',()=>viaOptions(src,data,schematic));
      if(options){
       report.moveCount=options.jobs.length;
       if(options.jobs.length)report.actions.push({type:'move-vias',items:options.jobs.map(g=>g.j.land)});
       page('via-moves.html','对照移孔和走线',movePage(options,schematic));
      }
      if(report.drills.edges&&!connectOnly&&(!request||request.action==='escape-vias')){
       log('试算孔边出线和相邻信号改道，预测内层供电连通');
       escapes=attempt('联合移孔与改线',()=>escapeOptions(src,data,schematic));
       if(escapes){
        const {moves,detours}=escapes.request;
        report.escape={count:moves.length,detours:detours.map(d=>d.net),blocked:escapes.blocked.length};
        report.actions.push({type:'escape-vias',items:moves.map(m=>m.land)});
        page('fanout.html','联合移孔与邻线对照',escapePage(escapes));
       }
      }
      if(!draftStep&&(!request||request.action==='route-trees')){
       log('试算多端信号网络，检查跨层出线和焊盘间距');
       trees=attempt('整网重布',()=>treeOptions(src,data,schematic));
       if(trees?.plans.length){
        report.treeCount=trees.plans.length;
        report.actions.push({type:'route-trees',items:trees.plans.map(p=>p.request.routes.map(t=>t.net))});
        page('tree-routes.html','逐网对照跨层布线',treePage(trees));
       }
      }
     }
    }
   }
   const review=pinReview(original,data);
   report.pinReview=review.counts;
   page('schematic.html','原理图与焊盘对照',schematicPage(original,channels?.request??padPreview?.request,review));
  }else{
   report.schematicUnavailable=true;
   const diagnostic=data.pads?.value?.components?.some(c=>!c.pads?.length)&&
    attempt('仅供复核的无引脚对象',()=>pinlessCheck(src,data,schematic));
   if(diagnostic?.issues.some(t=>t.kind==='PCB_ONLY_PINLESS')){
    const markers=diagnostic.issues.filter(t=>t.kind==='PCB_ONLY_PINLESS');
    report.pinless=markers;
    report.notes.push({title:'仅 PCB 存在的无引脚对象',reason:markers.map(t=>t.ref+' '+(t.name||t.footprint)).join('、')+'。原始标识保持不变，仍需核实网表。'});
    page('pinless.html','保留板上无引脚对象并核对其余引脚',schematicPage(diagnostic,undefined,pinReview(diagnostic,data)));
   }else if(diagnostic){
    report.schematic=diagnostic.summary;
    delete report.schematicUnavailable;
    report.notes.push({title:'已关联的无引脚对象',reason:'已单独核对双网表和实体焊盘清单。常规电气修复仍保留严格的引脚检查。'});
    page('pinless.html','核对已关联标记、引脚和实体孔',schematicPage(diagnostic,undefined,pinReview(diagnostic,data)));
   }
  }
 }
 let marker;
 if(mayMark&&!report.ratlines&&report.errors.length===1&&report.errors[0].kind==='Netlist Error'){
  marker=attempt('纯丝印标记的图页与板图关联',()=>markerPlan(src,data,schematic,request));
  if(marker){
   const {ref,name,nets,formatErrors}=marker.report;
   report.marker={ref,name,nets,formatErrors};
   page('marker.html','核对丝印、原理图空位及 BOM',markerPage(marker));
  }
 }
 let array;
 if(!draftStep&&schematic&&data.cam&&b.inventory.LINE&&(!request||doArray)&&!trial&&
   report.ratlines>=2&&report.errors.some(t=>t.type==='Connection Error'&&t.kind==='SMD Pad')&&
   report.errors.every(t=>t.type==='Netlist Error'||t.type==='Connection Error'&&['SMD Pad','Via'].includes(t.kind))){
  array=attempt('焊盘阵列识别与逐段试布',()=>arrayPlan(src,data,schematic,request));
  if(array){
   const {groups,layer,widthMil}=array.report;
   report.array={nets:groups.length,layer,widthMil,pins:groups.flatMap(t=>t.pads).length,spans:report.ratlines};
   if(array.report.matrix)Object.assign(report.array,{matrix:true,vias:array.jobs.flatMap(t=>t.vias).length});
   page('pad-array.html',array.report.matrix?'检查阵列行列、切换层与调整孔位方向':'检查阵列断点和选择逐段绕行',arrayPage(array.report,array.ticket));
  }
 }
 const doBlank=routeBlank||request?.action==='route-blank';
 const doSpace=spaceStitches||request?.action==='space-stitches';
 const doLocked=request?.action==='review-locked-vias';
 const doContacts=request?.action==='review-numbered-links';
 if(!draftStep&&original&&!report.ratlines&&(!request||doEnd)&&report.errors.some(e=>e.kind==='Netlist Error'||e.kind==='Hole to Hole')){
  attempt('网表与全部钻孔交叉检查',()=>{
   const physical=boardReport(verifiedCopperSnapshot(b,data),data,original);
   page('board-evidence.html','核对网表、封装孔、过孔与槽孔',boardEvidencePage(physical));
   report.boardEvidence=physical.summary;
  });
 }
 let endPlan;
 if(!draftStep&&!trial&&original&&!report.ratlines&&(!request||doEnd)&&report.errors.some(e=>e.kind==='SMD Pad to Track')){
  endPlan=attempt('差分线端间距',()=>trackEndPlan(src,data,schematic));
  if(endPlan?.sites.length){
   report.trackEnds={count:endPlan.sites.length,blocked:endPlan.blocked.length};
   page('track-ends.html','查看差分线端、过孔与相邻焊盘',trackEndPage(endPlan));
  }
  for(const t of endPlan?.blocked??[])report.notes.push({title:'未提供线端改动 '+t.id,reason:t.reason});
 }
 let contacts;
 if(!draftStep&&original&&!report.ratlines&&(!request||doContacts)&&report.errors.some(e=>e.kind==='SMD Pad to SMD Pad')&&
  data.pads?.value?.components?.some(c=>c.pads?.some(p=>p.num==='3')&&data.pair?.value?.pcb?.components?.[c.uid]?.props?.Name==='ISEN_SHORT /NI')){
  contacts=attempt('编号采样焊盘',()=>numberedPlan(src,data,schematic,request));
  if(contacts){
   const p=contacts.preview;
   report.contacts={count:p.items.length,pairs:p.pairs.length,violations:p.count};
   report.actions.push({type:'review-numbered-links',items:p.items.map(t=>t.ref)});
   page('contacts.html','核实电感采样短接、第三焊盘和飞针点',contactPage(p));
  }
 }
 let spacing,lockedChoices,nested;
 if(!draftStep&&original&&!report.ratlines&&(!request||doSpace||doLocked||doNested)&&report.errors.some(e=>e.kind==='Hole to Hole')){
  spacing=attempt('同网过孔间距',()=>spacingPlan(src,data,schematic));
  if(spacing){
   report.spacing={total:spacing.total,jobs:spacing.jobs.length,locked:spacing.locked,overlaps:spacing.overlaps.length};
   if(spacing.jobs.length)report.actions.push({type:'space-stitches',items:spacing.jobs.map(t=>t.key)});
   page('stitch-spacing.html','按网络查看孔距、重合孔与移孔方案',spacingPage(spacing));
   if((spacing.locked||spacing.other)&&!doSpace&&!trial){
    const state=attempt('锁定孔铜层检查',()=>verifiedCopperSnapshot(b,data));
    if(state&&spacing.other&&(!request||doNested)){
     nested=attempt('焊盘内重叠钻孔',()=>nestedPlan(state,data,original,spacing));
     if(nested?.jobs.length){
      report.nested={groups:nested.jobs.length,holes:nested.jobs.flatMap(j=>j.drop).length,blocked:nested.blocked.length};
      page('nested-drills.html','按焊盘检查钻孔重叠与铜环余量',nestedPage(nested));
     }
    }
    if(state&&spacing.locked&&!doNested&&!request?.field){
     lockedChoices=attempt('锁定孔逐组复核',()=>lockedOptions(state,spacing));
     if(lockedChoices){
      const jobs=lockedChoices.jobs;
      report.lockedChoices={groups:jobs.length,stacks:jobs.filter(j=>j.kind==='stack').length};
      page('locked-options.html','逐组核对锁定孔、重复钻孔和引线',lockedPage(lockedChoices));
     }
    }
    if(state&&spacing.locked&&!doNested&&(!request||request.field===true)){
     log('检查密集孔阵列、固定引线和其他钻孔，搜索多个移动方向');
     const field=doRings?undefined:attempt('密集孔组与固定引线',()=>fieldOptions(state,spacing));
     if(field?.jobs.length){
      report.viaField={groups:field.jobs.length,pairs:field.jobs.reduce((a,j)=>a+j.pairs.length,0)};
      page('via-field.html','按层核对密集孔阵列、引线接触和孔距',lockedPage(field));
      if(doLocked)lockedChoices=field;
     }
     if(!request||doRings){
      log('扩展搜索并逐层核实固定走线和铜环接触，锁定孔只提供待复核方案');
      const contacts=attempt('扩展移孔与铜环接触',()=>fieldOptions(state,spacing,true));
      if(contacts?.jobs.length){
       report.contactField={groups:contacts.jobs.length,pairs:contacts.jobs.reduce((a,j)=>a+j.pairs.length,0)};
       page('via-contacts.html','复核扩展移距、固定走线与铜环接触点',lockedPage(contacts));
       if(doRings)lockedChoices=contacts;
      }
     }
    }
   }
  }
 }
 let blank;
 if(!full&&!draftStep&&!b.inventory.LINE&&!b.inventory.VIA&&original&&report.ratlines&&(!request||doBlank)){
  blank=attempt('空板自动布线',()=>blankPlan(src,data,schematic));
  if(blank){
   report.blank={jobs:blank.jobs.length,skipped:blank.skipped.length};
   report.actions.push({type:'route-blank',items:blank.jobs.map(t=>t.net)});
   page('blank.html','选择空板待布网络',blankPage(blank));
  }
 }
 const compareTrial=(board,captured)=>{
  if(schematic)checkLink(board,captured,schematic,original,data);
 };
 log('核对原生走线、焊盘、制版输出与内存网络');
 // A footprint VIA is not a physical pin. Keep the legacy repair
 // pipeline closed and use the verified footprint-aware report instead.
 const embedded=!!(copper?.report.embedded||packages?.view.summary.embedded||viaProbeNets(b));
 const cam=holes||full||embedded||chip||!data.cam?undefined:attempt('钻孔与制版文件',()=>camAudit(src,data));
 const targets=new Set(data.drc.value.before.ratlines.flatMap(t=>[t.startId,t.endId]));
 const plots=cam&&targets.size?attempt('补线制版证据',()=>plotEvidence(src,data,targets,cam)):undefined;
 const plan=holes||full||embedded||chip?undefined:attempt('差分线头',()=>suggestTerminals(src,data,plots));
 if(embedded&&report.pairs)report.notes.push({title:'差分线头未试修',reason:'封装含过孔，通用差分补线未覆盖此封装。请人工核对。'});
 if(plan){
  const {counts,loose}=plan.report;
  Object.assign(report,{counts,loose,blocked:plan.blocked});
  if(plan.preview){
   report.regions=plan.request.regions;
   report.contacts=plan.request.jobs.filter(j=>j.reviewPolygonHole).map(j=>plots.contacts.get(j.pad));
   save('terminals.json',plan.request);
   report.actions.push({type:'terminals',items:plan.request.jobs.map(j=>j.net)});
   attempt('补线预览',()=>page('terminals.html','逐对查看补线',terminalPage(src,data,plan.request,plan.preview.report,plots?.contacts)));
  }
 }
 let headers;
 if(cam){
  report.cam={holes:cam.holes.total,pads:cam.pads,cases:cam.cases.length,unresolved:cam.unresolved,rounds:cam.rounds.map(t=>t.id)};
  attempt('制版复核页',()=>page('cam.html','查看钻孔与铜桥',camPage(src,data,cam)));
  if(cam.cases.some(c=>c.kind==='BRIDGE_REVIEW')||schematic&&data.pair&&(!original||original.issues.length))attempt('局部双网表与采样路径',()=>{
   const view=senseAudit(src,data,schematic);
   if(view.sheets){
    const s=view.sheets;
    if(s.headers.length&&(!request||request.action==='rekey-headers')){
     const plan=attempt('排针移孔试算',()=>headerPlan(src,data,schematic));
     headers=plan?.preview;
     if(headers){
      view.mirror=attempt('图页内排针封装核对',()=>headerMirror(schematic,plan).approval);
      view.headerPreview=headers;
      report.headerPreview=headers.items.length;
     }
    }
    page('pin-diff.html','对照原理图引脚与实钻孔位',linkPage(view));
    report.localPins={aliases:s.aliases.length,headers:s.headers.map(h=>h.ref),differences:s.differences.length,
     channels:s.channels,active:s.active,deleted:s.deleted};
   }
   if(view.groups.length||view.sheets){
    const {headerPreview,...audit}=view;
    save('sense.json',audit);
   }
   if(view.groups.length){
    page('sense.html','追踪电感采样路径',sensePage(view));
    report.sense={groups:view.groups.length,bridges:view.bridges,pending:view.pending.length,
     checked:view.sheets?.groups.filter(g=>g.ok).length,violations:view.violations,...view.stats};
   }
  });
 }
 let autoNets;
 if(!draftStep&&schematic&&data.pair&&cam&&!report.ratlines&&
    (aliasRequest||!request&&!trial&&report.localPins?.aliases&&!report.localPins.channels&&
     report.errors.length===1&&report.errors[0].type==='Netlist Error')){
  autoNets=attempt('自动网络名与桥接铜核对',()=>{
   const {template,view,candidate}=aliasPlan(src,data,schematic,request);
   return {template,view,candidate};
  });
  if(autoNets){
   const {view,template}=autoNets;
   report.autoNets=view.counts;
   report.actions.push({type:'align-auto-nets',items:view.items.map(t=>t.from)});
   page('auto-nets.html','按完整端点核对自动网名和桥接铜',aliasPage(view,template));
  }
 }
 let emptyPads;
 if(!draftStep&&schematic&&data.pair&&cam&&!report.ratlines&&
    (emptyRequest||!request&&!trial&&report.localPins?.differences)){
  emptyPads=attempt('空网焊盘复核',()=>emptyPlan(src,data,schematic,request));
  const v=emptyPads?.view;
  if(v&&(v.groups.length||v.blocked.length)){
   page('empty-pads.html','核对空网孔和重复编号',emptyPage(v));
   report.emptyPads={groups:v.groups.length,locked:v.blocked.flatMap(t=>t.refs)};
   if(v.groups.length)report.actions.push({type:'repair-empty-pads',items:v.groups.flatMap(t=>t.refs)});
  }
 }
 let ground;
 if(sheetId&&data.sheet&&data.pair&&cam&&!report.ratlines){
  ground=attempt('安装孔图页接地核对',()=>groundPlan(src,data,schematic,request));
  if(ground){
   const {view}=ground;
   page('ground-symbols.html','逐孔核对接地引脚和实物焊盘',groundReview(view));
   report.groundSymbols={count:view.items.length,...view.before};
   report.actions.push({type:'repair-ground-symbols',items:view.items.map(t=>t.ref)});
  }
 }
 const tieRequest=request?.action==='convert-sense-ties';
 let ties;
 if(!draftStep&&schematic&&data.pair&&report.sense?.bridges&&(tieRequest||!request&&!trial)){
  ties=attempt('采样铜桥试算',()=>tiePlan(src,data,schematic,request));
  if(ties){
   const p=ties.preview;
   page('ties.html','逐处核对采样铜桥和两端网络',tiePage(p));
   report.ties={count:p.items.length,footprints:p.footprints,violations:p.drc-p.unrelated};
   report.actions.push({type:'convert-sense-ties',items:p.items.map(t=>t.ref)});
  }
 }
 const identityRequest=request?.action==='repair-identifiers';
 let identities;
 if(!draftStep&&schematic&&data.pair&&cam&&!report.ratlines&&
    (identityRequest||!request&&!trial&&report.errors.some(t=>t.type==='Netlist Error')&&
     (!original||original.issues.length&&original.channels.length))){
  identities=attempt('转换工程标识复核',()=>identityPlan(src,data,schematic,request));
  if(identities){
   const {summary:s,channels,devices}=identities.view;
   report.identifiers=s;
   if(s.devices||s.eligible)report.actions.push({type:'repair-identifiers',
    items:[...new Set([...devices,...channels].map(c=>c.ref))]});
   page('identifiers.html','核对器件标识与引脚差异分类',identityPage(identities));
  }
 }
 const askedBus=!!request&&Array.isArray(request.nets);
 let mounts;
 if(!schematic&&!report.ratlines&&cam?.cases.some(c=>c.kind==='SLOT_REVIEW')&&(!request||request.action==='recess-mounts')){
  mounts=attempt('安装孔退让',()=>mountPreview(src,data));
  if(mounts){
   page('mounting.html','逐孔查看接地焊盘',mountPage(mounts));
   report.mounts=mounts.groups.map(g=>g.ref);
  }
 }
 // Mixed cases need pads for the empty links and two measured tips for
 // every broken link. Pad-only jobs keep the ordinary bus workflow.
 const chooseLength=request?.action==='plan-lengths',applyLength=request?.action==='tune-lengths';
 const lengths=solver&&map&&schematic&&!draftStep?createRequire(import.meta.url)('../../../solver/lengths.mjs'):null;
 let placement;
 if(chooseLength||applyLength){
  placement=attempt('搜索同网长度调整位置',()=>{
   check(solver&&lengths&&data.pair&&data.cam&&data.bus,'需要多层求解器、内存线、完整图纸和制版输出');
   log('搜索可用走线，检查各网络能否同时达到目标长度');
   return lengths.lengthPlan(solver,src,data,schematic,request);
  });
  if(chooseLength&&placement?.retry){
   const {blocked,ready,tests,pairs}=placement.retry;
   report.lengthIssues={blocked,ready,tests,pairs,met:!!placement.retry.met};
   page('length-review.html',placement.retry.met?'查看已达标分组':'调整未通过试算的目标',lengths.lengthPage(placement));
   if(!placement.retry.met)report.actions.push({type:'plan-lengths',items:ready});
  }else if(placement){
   report.lengthPlan=placement.summary;
   page('length-preview.html','逐线确认长度调整位置与路径',lengths.lengthPage(placement));
   report.actions.push({type:'tune-lengths',items:placement.records.map(t=>t.net)});
  }
 }
 const clearanceRequest=request?.action==='repair-clearance';
 let clear,conflict;
 if(!draftStep&&(clearanceRequest||!request&&!trial&&map&&schematic&&!report.ratlines&&
    report.errors.some(t=>t.type==='Clearance Error'&&t.kind==='Track to Track'))){
  conflict=attempt('内层走线冲突复核',()=>{
   check(map&&schematic&&data.cam&&data.pair&&data.bus,'需要内存分组、原理图、原生网表及制版文件');
   clear=createRequire(import.meta.url)('../../../solver/clearance.mjs');
   return clear.clearancePlan(src,data,schematic);
  });
  if(conflict){
   report.clearance=conflict.summary;
   page('clearance.html','逐处查看铜线重叠或间距不足',clear.clearancePage(conflict));
   if(solver)report.actions.push({type:'repair-clearance',items:conflict.records.map(t=>t.net)});
   else report.notes.push({title:'仅检查',reason:'试修请使用带多层求解器的程序包或指定 --solver。'});
  }
 }
 const memoryRequest=request?.action==='memory-gaps';
 const gaps=report.opens.filter(r=>b.items.get(r.from)?.type==='LINE'&&b.items.get(r.to)?.type==='LINE');
 let linked;
 if(!draftStep&&(linkedRequest||mayChain&&mayBend&&gaps.length&&gaps.length<report.ratlines)){
  linked=attempt('串联电容两侧联合布线',()=>{
   check(cam&&data.pair&&schematic,'需要原理图、焊盘和制版记录');
   log('核对电容两端的实际引脚，联合求解多焊盘差分线和另一外层的转角');
   const group=linkedPlan(src,data,schematic,request);
   page('linked.html','沿串联电容查看两侧路径和长度差',linkedPage(group));
   save('linked.json',group.choice);
   report.linked=group.summary;
   report.actions.push({type:group.choice.action,items:group.choice.routes.map(t=>t.net)});
   return group;
  });
 }
 let chains;
 if(!draftStep&&(chainRequest||mayChain&&report.ratlines&&!gaps.length)){
  chains=attempt('多焊盘差分布线',()=>{
   check(cam&&data.pair&&schematic,'需要原理图、焊盘及制版证据');
   log('按飞线核对引脚顺序，联合求解每段路径和整对长度差');
   const group=chainPlan(src,data,schematic,request);
   page('chains.html','逐对选路与检查串接焊盘',chainPage(group));
   save('chains.json',group.choice);
   report.chains=group.summary;
   report.actions.push({type:group.choice.action,items:group.choice.routes.map(t=>t.net)});
   return group;
  });
 }
 let bends;
 if(!draftStep&&(cornerRequest||mayBend&&gaps.length&&gaps.length===report.ratlines)){
  bends=attempt('差分组折角',()=>{
   check(cam&&data.pair&&schematic&&gaps.length===report.ratlines,'缺少完整图纸、制版证据或线对线飞线');
   log('据原生飞线、规则和两端残线，联合搜索整组差分折角');
   const group=cornerPlan(src,data,schematic,request);
   page('corners.html','选择差分组折角和查看长度差',cornerPage(group));
   save('corners.json',group.choice);
   report.corners=group.summary;
   report.actions.push({type:'route-corners',items:group.choice.routes.map(t=>t.net)});
   return group;
  });
 }
 const brokenMemory=map&&gaps.length>0&&gaps.length<=32&&report.ratlines-gaps.length<=32&&
  report.opens.every(r=>map.lanes.some(l=>l.data.includes(r.net)));
 let memory,restore;
 if((brokenMemory||memoryRequest)&&!draftStep&&(!request||memoryRequest)){
  restore=attempt('内存线断点复核',()=>{
   check(solver&&schematic&&data.pair&&data.cam&&data.bus&&brokenMemory,'需要求解器、完整图页、制版文件和成对内存线断点');
   memory=createRequire(import.meta.url)('../../../solver/memory.mjs');
   log('核对内存数据线的原生线头、原理图端点、实际线长与既有错误');
   return memory.memoryPlan(solver,src,data,schematic,request);
  });
  if(restore){
   const {command,routes}=restore.request;
   report.memoryBreaks={count:routes.length,baseline:restore.c.baseline.length,extensions:command.extensions.length};
   if(restore.bus){
    report.memoryBreaks.unwired=command.bundle.nets.length;
    report.memoryBreaks.banks=command.bundle.banks.length;
    page('memory-banks.html','按组查看新走线、设置避让区与补长',busPage(restore.candidate,command.bundle,restore.bus,
     {command,cuts:routes.map(j=>j.net)}));
   }
   report.actions.push({type:'memory-gaps',items:restore.c.order});
   save('memory-gaps.json',command);
   page('memory-preview.html','逐线检查内存断点与指定补长量',memory.memoryPage(restore));
  }
 }
 const paired=request?.action==='route-inner-pair'||lengthTargets?.channels!==undefined;
 const innerRequest=request?.action==='route-inner-bank'||request?.action==='route-inner-pair';
 if(lengthTargets!==undefined)check(map&&schematic&&report.ratlines===(paired?128:64)&&
   report.opens.every(r=>map.lanes.some(l=>l.data.includes(r.net))&&b.shapes.some(t=>t.net===r.net&&t.via)),
   '--length-targets 需要原理图、固定过孔，以及单通道 64 条或双通道 128 条完整数据线');
 let inner;
 if(!draftStep&&map&&schematic&&!trial&&!constraints&&(innerRequest||!request&&
    report.ratlines>0&&(report.ratlines<=32||report.ratlines===64||paired&&report.ratlines===128)&&
    report.opens.every(r=>map.lanes.some(l=>l.data.includes(r.net))&&b.shapes.some(t=>t.net===r.net&&t.via)))){
  const affected=map.lanes.filter(l=>report.opens.some(t=>l.data.includes(t.net)));
  const part=affected.length>1&&report.ratlines<8*affected.length;
  inner=attempt(part?'保留原线的跨组内存补线':report.ratlines<8?'保留同组走线的内存补线':'保留过孔的内存整组布线',()=>{
   log('核对 '+report.ratlines+' 条飞线的扇出、过孔和插槽，按各组选通长度搜索内层路径');
   let next;
   try{
    if(paired){
     const next=innerPairPlan(src,data,schematic,request?requestTable(request):lengthTargets,
      request?.plans[0].reviewedPlane?.layer??referenceLayer,log);
     if(request)checkPairTicket(request,next.report);
     const v=next.report;
     pairPages(v,next.blocks,page,routingStack(b).order);
     report.inner={group:v.banks.map(t=>t.group[0]).join(' + '),
      layer:[...new Set(v.banks.flatMap(t=>t.jobs.map(j=>j.layer??t.layer)))].join('、'),count:128,
      lines:v.lines,spread:Math.max(...v.banks.map(t=>t.spreadMil))};
     return next;
    }
    next=innerPlan(src,data,schematic,request?.avoid,request?.targets??lengthTargets,request?.reviewedPlane?.layer??referenceLayer);
   }
   catch(e){
    if(e.bound){
     const {net,lowerMil,limitMil,excessMil}=e.bound;
     report.innerBound={...e.bound};
     if(part){
      report.notes.push({title:'联合补线整体暂停',reason:report.ratlines+' 条飞线均保留。仅用原板固定障碍核算联合窗口，已排除其他组的试布线和临时预留通道。'});
     }
     report.notes.push({title:net+' 已停止重复试布',reason:'固定当前窗口、层、端点、保留线及线宽间距时，平面线长至少 '+lowerMil+' mil，比上限 '+limitMil+' mil 多出至少 '+excessMil+' mil。请复核布线范围和等长目标。'});
    }
    if(e.detour)attempt('超长绕行定位',()=>{
     page('inner-detour.html','定位超长绕行，查看保留线上的复核点',detourPage(e.detour));
     report.detour=detourSummary(e.detour);
     const reduced=report.detour.reduced;
     if(reduced)report.notes.push({title:'只调整其他同组走线仍会超长',
      reason:'固定 '+reduced.fixed.map(t=>t.net).join('、')+' 及当前窗口等条件，仅在下界计算中同时忽略同组另外 '+reduced.ignored.length+' 条原线的内层线段，仍至少超长 '+reduced.excessMil+' mil。未移动或解锁任何走线。'});
    });
    if(e.diagnosticFailure)report.notes.push({title:'超长绕行定位',reason:String(e.diagnosticFailure).slice(0,200)});
    throw e;
   }
   if(request)checkInnerTicket(request,next.report);
   const v=next.report;
   page('inner-bank.html',v.partial?'查看同组保留线、补线路径与长度':'查看内存整组路径、补长和避让区',innerPage(v,next.context,next.review,next.decision));
   report.inner={group:v.group,layer:v.layer,count:v.jobs.length,lines:v.lines,spread:v.spreadMil,
    ...(v.partial?{retained:v.partial.retained.length}:{})};
   return next;
  });
 }
 if(referenceLayer!==undefined)check(paired?inner?.report?.banks[0].reference:inner?.report?.reference,'没有通过相邻铺铜层复核的内存优化方案。');
 if(lengthTargets!==undefined)check(inner,'指定长度的整通道规划失败，详见检查记录。');
 const pending=!inner&&!innerRequest&&!report.innerBound&&!brokenMemory&&map&&attempt('待布数据线识别',()=>identifyBuses(map,data.drc.value.before.ratlines));
 const bundle=pending&&data.bus&&(!request||askedBus)&&attempt('内存总线规划',()=>{
  log('从选通与已布网络推导几何目标，试算过孔和内层走线');
  return planBundle(src,data,request);
 });
 if(bundle){
  const {basis,request:q,report:p,candidate}=bundle;
  const summary=(basis,q,p)=>({...basis,from:q.from,to:q.to,layer:q.layer,widthMil:q.widthMil,diameterMil:q.diameterMil,holeMil:q.holeMil,
   selectedMil:q.targetMil,toleranceMil:q.toleranceMil,lines:p.lines,vias:p.vias,spreadMil:p.spreadMil,
   ...(p.timing?{timing:p.timing}:{}),...(p.siteDelta?{siteDelta:p.siteDelta}:{})});
  report.bus=q.banks?{banks:q.banks.map((g,i)=>summary(basis.banks[i],g,p.banks[i])),lines:p.lines,vias:p.vias}:summary(basis,q,p);
  save('lane-map.json',map);
  save('bus.json',q);
  report.actions.push({type:'bus',items:q.nets});
  page('bus.html','查看总线和调整避让区',busPage(candidate,q,{...p,basis}));
 }
 if(map&&data.bus&&!pending&&!brokenMemory&&!inner&&!innerRequest)attempt('内存分组复核',()=>{
  const audit=laneAudit(src,data,map);
  report.memory={nets:audit.nets,groups:audit.groups.length,outliers:audit.groups.filter(g=>g.finding==='OUTLIER').map(g=>g.id)};
  save('lane-map.json',map);
  page('lanes.html','查看内存分组',lanePage(src,audit));
  if(!request&&!trial&&solver&&lengths&&data.pair&&data.cam&&!report.ratlines&&
    report.errors.every(e=>['Netlist Error','Clearance Error in the same footprint'].includes(e.type))){
   const menu=lengths.lengthInputs(audit,schematic.digest);
   page('lengths.html','逐线补长或按 DQS 偏差调整内存数据线',lengths.lengthPage(menu));
   report.actions.push({type:'plan-lengths',items:menu.rows.map(t=>t.net)});
  }
 });
 const rounds=cam?.rounds.length&&(!schematic||original&&!original.issues.length&&!original.channels.length)?
  {sha256:b.digest,pins:report.cam.rounds}:undefined;
 if(rounds){
  save('rounds.json',rounds);
  report.actions.push({type:'rounds',items:rounds.pins});
 }
 if(draftStep){
  if(constraints&&!report.multi)report.draft={kind:'review',reason:'当前断路与给定条件不匹配，未尝试其他修改。'};
  else request=chooseStep(report,{chip,series,signals,stitch,escapes},connectOnly);
  log(report.draft.reason);
 }
 let failure;
 if(holeRequest||holes&&trial&&repour){
  try{
   check(holes,'定位孔改道请求未通过核验，详见首页');
   save('selected.json',holes.ticket);unchanged();
   log('仅改道 '+holes.removed.length+' 段走线，在副本中重铺并核实原有钻孔');
   const {saved,raw}=rebuild(join(dir,'rebuild'),meta,holes.candidate,undefined,schematic);
   save('rebuild/repour.json',raw);unchanged();
   const isolated=isolatePours(holes.candidate,saved,raw,true,true,true).candidate;
   log('独立重开，核对全板网络、机械孔间距和局部铺铜变化');
   const last=inspect(join(dir,'poured'),meta,isolated,holes.a.nets,undefined,true,fullSheet).data;
   for(const [k,v] of Object.entries(last))save('poured/host-'+k+'.json',JSON.stringify(v));
   const copy=project(join(dir,'poured'));
   check(copy.src===isolated&&copy.schematic?.digest===schematic.digest,'最终副本与定位孔方案不符');
   const v=verifyHoles(src,data,schematic,holes.ticket,{saved,raw,isolated,last});
   unchanged();
   page('hole-detour-checked.html','复核改道结果与铺铜变化',holePage(holes,v));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'定位孔改道未通过，请保留原板',reason:message(e)});
  }
 }else if(fullRequest||routeBlank&&full){
  report.mode=fullRequest?'request':'route-blank';
  try{
   check(full,'整板布线请求未通过复核，详见首页');
   save('selected.json',full.ticket);unchanged();
   log('预布 '+full.report.groups.length+' 条阵列主线，为 '+full.report.holes.length+' 个机械孔避让，调用嘉立创完成整板布线');
   const engine=matrixRouter(join(dir,'engine'),meta,full.input,full.a.nets,schematic,log,undefined,full.ticket.priority);
   save('engine/result.json',engine.raw);
   const job=json(join(dir,'engine','job.json'));
   unchanged();
   const {candidate}=adoptMatrix(src,full.seed,engine.saved,full.a.nets);
   log('核对阵列引导线，恢复原板规则，在独立副本中重铺');
   const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
   save('rebuild/repour.json',raw);unchanged();
   const isolated=isolatePours(candidate,saved,raw,true,true,true).candidate;
   log('独立重开，逐网复核焊盘、孔位、走线和各层制版记录');
   const last=inspect(join(dir,'poured'),meta,isolated,full.a.nets,undefined,true,fullSheet).data;
   for(const [k,v] of Object.entries(last))save('poured/host-'+k+'.json',JSON.stringify(v));
   const copy=project(join(dir,'poured'));
   check(copy.src===isolated&&copy.schematic?.digest===schematic.digest,'最终副本与重铺工程不符');
   const v=verifyFull(src,data,schematic,full.ticket,{...engine,job},{saved,raw,isolated,last});
   unchanged();
   page('matrix-board-checked.html','查看整板布线结果与各层复检',fullPage(full,v,isolated));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'整板试布未通过，请保留原板',reason:message(e)});
  }
 }else if(doMarker){
  report.mode='request';
  try{
   check(marker,'标记复核未通过，详见首页');
   save('selected.json',marker.ticket);unchanged();
   const capture=(tag,text)=>{
    const d=inspect(join(dir,tag),meta,text,markNets,undefined,true,markerSheet(marker.next)).data;
    for(const [k,v] of Object.entries(d))save(tag+'/host-'+k+'.json',JSON.stringify(v));
    const copy=project(join(dir,tag));
    check(copy.src===text&&copy.schematic?.digest===marker.next.digest,'标记副本与计划不一致');
    unchanged();return d;
   };
   log('在独立副本中读取标记通道，核对其余器件和制版输出');
   const probe=capture('probe',marker.board());
   const {candidate}=markerProbe(marker,probe);
   log('独立重开关联副本，重新检查原理图、PCB、全板网络和制版文件');
   const linked=capture('linked',candidate);
   const v=verifyMarker(marker,probe,linked);
   page('marker-checked.html','查看图页关联与制版复检',markerPage(marker,v));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'标记关联未通过，请保留原板',reason:message(e)});
  }
 }else if(doArray){
  report.mode='request';
  try{
   check(array&&repour&&!trial&&!draftStep,'未通过阵列检查，请查看首页保留的原因');
   const rats=data.drc.value.before.ratlines;
   save('selected.json',array.ticket);unchanged();
   const stage=(name,tag,text,record,control)=>{
    const {saved,raw}=record;save(name+'/repour.json',raw);unchanged();
    const isolated=control?isolateOpenArray(text,saved,raw,rats).candidate:isolatePours(text,saved,raw,true,true,true).candidate;
    const last=inspect(join(dir,tag),meta,isolated,arrayNets,undefined,true,{...schematic,compareNets:true}).data;
    for(const [k,v] of Object.entries(last))save(tag+'/host-'+k+'.json',JSON.stringify(v));
    unchanged();return {saved,raw,isolated,last};
   };
   log('在只重铺对照板上核对 '+rats.length+' 条飞线');
   const base=stage('control','reference',src,arrayControl(join(dir,'control'),meta,src,rats,schematic),true);
   check(sameOpenArray(base.last.drc.value.before.ratlines,rats),'只重铺对照重开后飞线改变');
   log('逐段补线，独立重开并比较引脚、网表、长度、制版和报错');
   const z=stage('rebuild','poured',array.candidate,rebuild(join(dir,'rebuild'),meta,array.candidate,undefined,schematic),false);
   const v=verifyArray(src,data,schematic,request,base,z);
   page('array-checked.html','查看阵列补线与原有问题',arrayPage(array.report,array.ticket,v));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'阵列复检未通过，请保留原板',reason:message(e)});
  }
 }else if(innerRequest){
  report.mode='request';
  try{
   check(inner&&repour&&map&&original&&!draftStep&&!trial,'内存整组布线前置检查未通过');
   if(paired)checkPairTicket(request,inner.report);
   else checkInnerTicket(request,inner.report);
   save('selected.json',request);unchanged();
   const complete=startProgress(save,request,inner.report,meta,src,data);
   const rats=data.drc.value.before.ratlines,byGroup=inner.report.partial?.byGroup;
   const processStage=(name,tag,base,rebuilt,control)=>{
    const {saved,raw}=rebuilt;
    save(name+'/repour.json',raw);unchanged();
    const isolated=control?(paired?isolateOpenArray(base,saved,raw,rats):isolateOpenByte(base,saved,raw,rats,byGroup)).candidate:
     isolatePours(base,saved,raw,true,true,true).candidate;
    complete(name,saved,raw);
    const last=inspect(join(dir,tag),meta,isolated,laneNets(map),undefined,true,schematic).data;
    for(const [k,d] of Object.entries(last))save(tag+'/host-'+k+'.json',JSON.stringify(d));
    unchanged();complete(tag,isolated,last);
    return {saved,raw,isolated,last};
   };
   log('先在未布线的独立副本中只重铺，确认 '+rats.length+' 条飞线和其他报错未变化');
   const controlResult=paired?arrayControl(join(dir,'control'),meta,src,rats,schematic):
    controlRebuild(join(dir,'control'),meta,src,rats,schematic,undefined,byGroup);
   const control=processStage('control','reference',src,controlResult,true);
   log('保留原有扇出和过孔，重铺自动布线副本，独立重开并比较两份制版输出');
   const trialData=processStage('rebuild','poured',inner.candidate,rebuild(join(dir,'rebuild'),meta,inner.candidate,undefined,schematic),false);
   const verifyRoutes=paired?verifyInnerPair:verifyInner;
   const v=verifyRoutes(src,data,schematic,inner,control,trialData);
   if(resume?.expected)check(equal(JSON.parse(JSON.stringify(v)),resume.expected),'原复检报告与重新计算的结果不符');
   const reference=paired?v.banks[0].reference:v.reference;
   if(reference){
    const output={src:trialData.isolated,data:trialData.last};
    const projection=referenceReport({report:v,output},reference.layer);
    page('reference.html','按网定位相邻层铺铜待查段',referencePage(projection));
    save('projection.json',{metrics:projection.metrics,nets:projection.rows.map(({path,...t})=>t)});
   }
   if(paired)pairPages(v,inner.blocks,page,routingStack(b).order);
   else page('inner-checked.html','查看 '+v.jobs.length+' 条内存线的内层布线复检',innerPage(v,inner.context,inner.review));
   save('recheck.json',v);report.trial=v;
   if(resume){
    check(equal(resume.events,innerSteps.map((stage,i)=>({stage,reused:i<resume.reused}))),
     '恢复顺序不符，无法确认已保存的采集记录');
    save('recovery.json',{status:'HOLD',source:v.source,proposal:v.hash,events:resume.events});
    report.resume.verified=true;
   }
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'内存整组布线未通过，请保留原输入',reason:message(e)});
  }
 }else if(doEnd){
  report.mode='request';
  try{
   check(endPlan?.sites.length&&repour&&!draftStep&&!trial,'须选择可复核的差分线端并允许重铺');
   const selected=chooseEnd(src,endPlan,splitEndRequest(request).base);
   save('selected.json',request);unchanged();
   const stage=(name,tag,text)=>{
    const {saved,raw}=rebuild(join(dir,name),meta,text,undefined,schematic);
    save(name+'/repour.json',raw);unchanged();
    const {candidate:isolated}=isolatePours(text,saved,raw,true,true,true);
    log('独立重开，核对两侧网表、全部差分对、铜层光绘和原有问题');
    const last=inspect(join(dir,tag),meta,isolated,data.bus.value.lengths.map(t=>t.net),undefined,true,{...schematic,compareNets:true}).data;
    for(const [k,d] of Object.entries(last))save(tag+'/host-'+k+'.json',JSON.stringify(d));
    unchanged();return {saved,raw,isolated,last};
   };
   log('在副本上缩回一处线端，保持原线宽、过孔和锁定标志，重铺并检查 DRC');
   const first=stage('rebuild','poured',selected.candidate);
   const v=checkEndTrial(src,data,schematic,request,first,text=>{
    log('已核对局部铺铜光绘，另建副本再次重铺，要求全部制版输出稳定');
    return stage('repeat','reopened',text);
   });
   page('track-end-checked.html','查看差分线端制版与长度复检',trackEndPage(endPlan,v));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   if(e.review?.type==='review-track-end'&&e.review.failed){
    save('track-end-held.json',e.review);
    if(e.boundary)save('track-end-boundary.json',e.boundary);
    page('track-end-held.html','线端试修未通过，查看制版差异',trackEndPage(endPlan,e.review,e.boundary,e.reason));
   }
   failure=e;report.failed=true;report.notes.push({title:'线端复检未通过，请勿使用试验副本',reason:message(e)});
  }
 }else if(doContacts){
  report.mode='request';
  try{
   check(contacts?.candidate&&repour&&!draftStep&&!trial,'须逐处确认编号采样焊盘并允许 --repour 重铺');
   save('selected.json',request);unchanged();
   const run=(text,stage,output)=>{
    const {saved,raw}=rebuild(join(dir,stage),meta,text,undefined,schematic);
    save(stage+'/repour.json',raw);unchanged();
    const {candidate:copy}=isolatePours(text,saved,raw,true,true,true);
    const recorded=inspect(join(dir,output),meta,copy,data.bus.value.lengths.map(t=>t.net),undefined,true,schematic).data;
    for(const [k,v] of Object.entries(recorded))save(output+'/host-'+k+'.json',JSON.stringify(v));
    unchanged();
    return {src:copy,data:recorded,saved,raw};
   };
   log('仅重铺原板并独立重开，用作制版对照');
   const control=run(src,'baseline','reference');
   log('在另一份离线副本中重铺已确认的采样连接，复核网表、制版和飞针点');
   const z=run(contacts.candidate,'rebuild','poured');
   const v=verifyNumbered(src,data,schematic,request,z.saved,z.raw,z.src,z.data,control);
   page('contacts-checked.html','查看编号采样铜桥复检和飞针变化',contactPage(contacts.preview,v));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'采样封装复检未通过，请勿使用中间副本',reason:message(e)});
  }
 }else if(doSpace||doLocked||doNested){
  report.mode=spaceStitches?'space-stitches':'request';
  try{
   check(spacing&&repour&&!draftStep,'请选择可复核的过孔组并允许 --repour 重铺');
   if(doLocked)check(lockedChoices&&!spaceStitches&&!trial&&!constraints,'须单独复核锁定过孔请求');
   if(doNested)check(nested?.jobs.length,'未找到证据完整的焊盘内锁定孔');
   const selection=doNested?{...chooseNested(src,nested,request),request}:doLocked?chooseLocked(src,lockedChoices,request):chooseSpacing(src,spacing,request);
   save('selected.json',selection.request);unchanged();
   let retained;
   if(doNested){
    log('单独重开仅减少钻孔的副本，保留原铺铜并采集制版与连接证据');
    retained=inspect(join(dir,'retained'),meta,selection.candidate,data.bus.value.lengths.map(t=>t.net),undefined,true,
     {...schematic,compareNets:true}).data;
    for(const [k,v] of Object.entries(retained))save('retained/host-'+k+'.json',JSON.stringify(v));
    unchanged();
   }
   log((doNested?'在副本中省去已选焊盘内的锁定过孔 ':doLocked?'在副本上试算已选锁定孔组 ':'试移过孔组 ')+selection.jobs.length+' 组并重建铺铜');
   const {saved,raw}=rebuild(join(dir,'rebuild'),meta,selection.candidate,undefined,schematic);
   save('rebuild/repour.json',raw);unchanged();
   const {candidate:isolated}=isolatePours(selection.candidate,saved,raw,true,true,true);
   log('独立重开，逐孔核对孔位、钻孔文件、全部铜层曝光和剩余报错');
   const last=inspect(join(dir,'poured'),meta,isolated,data.bus.value.lengths.map(t=>t.net),undefined,true,
    doNested||doLocked&&request.field?{...schematic,compareNets:true}:schematic).data;
   for(const [k,v] of Object.entries(last))save('poured/host-'+k+'.json',JSON.stringify(v));
   const verify=doNested?verifyNested:doLocked?verifyLockedTrial:verifySpacing;
   const v=verify(src,data,schematic,selection.request,saved,raw,isolated,last,retained);
   if(doNested){
    check(v.measured.every(t=>t.native),'复检缺少原生目标网络长度');
    page('nested-checked.html','复核保留的焊盘、过孔与整板钻孔',nestedPage(nested,v));
   }else if(doLocked)page('locked-checked.html','查看锁定孔复检和保留的接触层',lockedPage(lockedChoices,v));
   else page('stitch-checked.html','查看孔距修复与剩余报错',spacingPage(spacing,v));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'孔距试修未通过，请勿使用中间副本',reason:message(e)});
  }
 }else if(doBlank){
  report.mode=routeBlank?'route-blank':'request';
  try{
   check(blank&&!draftStep&&!repour,'需要已核对的未布线工程，空板布线不使用重铺选项');
   const choice=selectBlank(blank,request);
   save('selected.json',choice);unchanged();
   log('在独立副本中委托嘉立创布线，共 '+choice.selected.length+' 条网络');
   const base=guideSource(src,blank,choice);
   const routingSource=guardedInput(base,blank.obstacles);
   const pending=choice.selected.filter(n=>!choice.guide?.includes(n));
   if(choice.guide)log('保留已选的四触点引导线，自动布其余 '+pending.length+' 条网络');
   if(blank.obstacles.length)log('为 '+blank.obstacles.length+' 个非金属化孔设置仅限本次布线的避让区');
   const {saved,raw}=autorouter(join(dir,'engine'),meta,routingSource,pending,schematic,log,undefined,choice.priority,choice.guide);
   if(choice.guide)verifyGuide(base,saved,choice.guide);
   if(blank.obstacles.length)save('engine/keepouts.json',{input:sha(routingSource),holes:blank.obstacles});
   save('engine/saved.json',raw);unchanged();
   const candidate=adoptTracks(src,saved,choice.selected);
   log('从原始板图重新构建只增加走线和通孔的副本，独立重开检查');
   const measure=[...new Set([...(choice.priority??[]),...choice.selected])].slice(0,320);
   const next=inspect(join(dir,'trial'),meta,candidate,measure,undefined,true,schematic).data;
   for(const [k,v] of Object.entries(next))save('trial/host-'+k+'.json',JSON.stringify(v));
   const v=verifyBlank(src,data,schematic,choice,saved,candidate,next);
   unchanged();
   page('blank-checked.html','查看新增走线与剩余飞线',blankPage(blank,candidate,v));
   save('recheck.json',v);report.trial=v;
  }catch(e){
   failure=e;report.failed=true;report.notes.push({title:'空板试布未通过，请勿使用中间副本',reason:message(e)});
  }
 }else if(trial||request){
  const req=askedBus||bundle?bundle?.request:request??plan?.request??(!report.ratlines?rounds:undefined);
  if(chooseLength){
   if(!placement){
    failure=Error('没有通过检查的调整位置，详见报告');report.failed=true;
   }else if(placement.retry){
    report.notes.push(placement.retry.met?{title:'达到指定范围',reason:'没有超出容差的数据线，无需修改。'}:{title:'长度目标需要调整',reason:'本次没有产生可应用的方案。请打开调整页修改目标后重新选段。'});
   }else if(repour)report.notes.push({title:'选段预览',reason:'尚未替换走线。请在预览中逐线确认后再执行。'});
  }else if(linkedRequest||chainRequest||cornerRequest||trial&&!request&&(linked||chains||bends)){
   try{
    const plan=linked??chains??bends;
    check(repour&&plan,'请使用当前差分组的可行方案，并启用 --repour 重铺复检');
    const {candidate,choice}=plan,next={...schematic,checkPins:true};
    save('selected.json',choice);unchanged();
    const capture=(tag,board)=>{
     const d=inspect(join(dir,tag),meta,board,map?laneNets(map):witness,undefined,true,next).data;
     for(const [k,v] of Object.entries(d))save(tag+'/host-'+k+'.json',JSON.stringify(v));
     check(d.drc?.value?.before?.passed&&d.drc.value.before.ratlines.length===0,'差分组补线后仍有原生违规或飞线');
     unchanged();return d;
    };
    log('在独立副本逐对补线，检查原生长度、规则和连接');
    const middle=capture('trial',candidate);
    log('原生重铺，再次检查现有铜、网表、差分长度与制版文件');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,next);
    save('rebuild/repour.json',raw);unchanged();
    const board=isolatePours(candidate,saved,raw,true,true).candidate;
    const last=capture('poured',board);
    const {verified:v,strict}=(linked?verifyLinked:chains?verifyChains:verifyCorners)(project(input),data,choice,project(join(dir,'trial')),
     middle,project(join(dir,'rebuild')),raw,project(join(dir,'poured')),last);
    if(linked)page('linked-checked.html','检查两侧实际长度、配对和曝光',linkedPage(linked,v));
    else if(chains)page('chains-checked.html','复核焊盘顺序与重铺后实测长度差',chainPage(chains,v));
    else page('corners-checked.html','检查整组新线和重铺后实测长度差',cornerPage(bends,v));
    page('schematic-checked.html','补线后的图纸和引脚检查',schematicPage(strict));
    save('poured/verified.json',v);save('recheck.json',v);report.trial=v;
   }catch(e){
    failure=e;report.failed=true;report.notes.push({title:linkedRequest||linked?'两侧联合布线未通过，请勿使用中间副本':chainRequest||chains?'多焊盘布线未通过，请勿使用中间副本':'差分折角复核失败，请勿使用中间副本',reason:message(e)});
   }
  }else if(aliasRequest){
   try{
    check(autoNets&&repour,'请从当前工程的自动网名页导出完整请求，并允许重铺复检');
    const {candidate}=autoNets,next={...schematic,checkPins:true};
    save('selected.json',request);unchanged();
    const capture=(tag,board)=>{
     const dest=join(dir,tag);
     const d=inspect(dest,meta,board,map?laneNets(map):witness,undefined,true,next).data;
     for(const [k,v] of Object.entries(d))save(tag+'/host-'+k+'.json',JSON.stringify(v));
     check(d.drc?.value?.before?.passed&&d.drc.value.before.ratlines.length===0,'同步副本仍有原生违规或飞线');
     unchanged();return d;
    };
    log('整体同步已确认的自动网名和桥接铜引用，重开检查规则与飞线');
    const middle=capture('trial',candidate);
    log('重建铺铜后另开副本，复核网络、钻孔、飞针和制版文件');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,next);
    save('rebuild/repour.json',raw);unchanged();
    const board=isolatePours(candidate,saved,raw,true,true).candidate;
    const last=capture('poured',board);
    const {verified:v,strict,view}=verifyAliases(project(input),data,request,project(join(dir,'trial')),
     middle,project(join(dir,'rebuild')),raw,project(join(dir,'poured')),last);
    page('auto-checked.html','查看重铺后网名、桥接铜与飞针结果',aliasPage(view,undefined,v));
    page('schematic-checked.html','网名同步后的严格对照',schematicPage(strict));
    page('alias-pins.html','复查仍缺失的引脚和未编号孔',linkPage(senseAudit(board,last,schematic)));
    save('poured/verified.json',v);save('recheck.json',v);report.trial=v;
   }catch(e){
    failure=e;report.failed=true;report.notes.push({title:'自动网名复核失败，请勿使用中间副本',reason:message(e)});
   }
  }else if(emptyRequest){
   try{
    check(emptyPads?.candidate,'请使用当前原始工程导出的空网焊盘请求');
    const {candidate,next,pages,view}=emptyPads;
    save('selected.json',request);unchanged();
    log('在独立副本核对空网焊盘、图页内封装、孔位和飞针名称');
    const dest=join(dir,'trial');
    const last=inspect(dest,meta,candidate,map?laneNets(map):witness,undefined,true,next);
    for(const [k,v] of Object.entries(last.data))save('trial/host-'+k+'.json',JSON.stringify(v));
    const disk=project(dest);
    check(disk.meta===meta,'修订期间工程清单发生变化');
    const v=emptyPads.verify(disk,last.data);
    const {before,after}=formatPair(next,pages,'trial');
    v.format=compareFormats(before,after,schematic,next,pages);
    disk.unchanged();
    page('empty-checked.html','复查编号、锁定实例和飞针变更',emptyPage(view,v,request));
    page('empty-pins.html','核对修订后的网表差异',linkPage(senseAudit(candidate,last.data,disk.schematic)));
    save('recheck.json',v);report.trial=v;
    if(repour)report.notes.push({title:'保留铺铜',reason:'本次只改空网编号，几何和铺铜保持不变。'});
   }catch(e){
    failure=e;report.failed=true;report.notes.push({title:'空网焊盘复核失败，请勿使用试验文件',reason:message(e)});
   }
  }else if(groundRequest){
   try{
    check(ground?.candidate,'请使用安装孔复核页中按当前板图和原理图导出的请求');
    save('selected.json',request);unchanged();
    log('重开原理图试修副本，逐项检查电气连接、实物焊盘、原生告警及制版文件');
    const dest=join(dir,'trial');
    const last=inspect(dest,meta,src,map?laneNets(map):witness,undefined,true,ground.candidate);
    for(const [k,v] of Object.entries(last.data))save('trial/host-'+k+'.json',JSON.stringify(v));
    unchanged();
    const disk=project(dest);
    check(disk.meta===meta,'工程清单改变');
    const v=ground.verify(disk.src,disk.schematic,last.data);
    disk.unchanged();
    page('ground-checked.html','比较原理图检查和余下差异',groundReview(ground.view,v));
    const after=senseAudit(src,last.data,disk.schematic);
    page('ground-pins.html','查看更新后的双网表引脚对照',linkPage(after));
    save('recheck.json',v);
    report.trial={type:request.action,items:v.refs,hash:v.hash,drc:v.after.pcb,ratlines:0,groundSymbols:v,warning:v.warning};
    if(repour)report.notes.push({title:'保留铺铜',reason:'本次仅改原理图，PCB 及其铺铜逐字节保留。'});
   }catch(e){
    failure=e;report.failed=true;report.notes.push({title:'安装孔图页修复未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(tieRequest){
   try{
    check(repour&&ties?.candidate,'需要当前完整工程导出的逐处确认请求，并启用重铺复检');
    const {candidate,preview}=ties;
    save('selected.json',request);unchanged();
    const capture=(tag,board)=>{
     const next=inspect(join(dir,tag),meta,board,map?laneNets(map):witness,undefined,true,schematic);
     for(const [k,v] of Object.entries(next.data))save(tag+'/host-'+k+'.json',JSON.stringify(v));
     unchanged();
     return next.data;
    };
    log('在独立副本核对桥接铜、阻焊、钢网、飞针和双网表');
    const first=capture('trial',candidate),a=ties.verify(candidate,first);
    log('重铺并重开桥接铜副本，复查全部制版文件和剩余错误');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
    save('rebuild/repour.json',raw);unchanged();
    const {candidate:isolated,report:proof}=isolatePours(candidate,saved,raw,true);
    const last=capture('poured',isolated);
    checkTieRebuild(data,first,raw,proof,last);
    const final=ties.verify(isolated,last);
    const v={...final,status:'HOLD',drc:[preview.drc,a.drc,final.drc],outlines:proof.outlines,
     changed:proof.changed,warning:preview.warning};
    save('poured/verified.json',v);
    save('recheck.json',v);
    page('ties-checked.html','重铺后核对采样铜桥与残留差异',tiePage(preview,v));
    report.trial={type:request.action,items:preview.items.map(t=>t.ref),hash:v.hash,drc:final.drc,
     ratlines:final.ratlines,ties:v,poured:{hash:v.hash,changed:v.changed,outlines:v.outlines},warning:v.warning};
   }catch(e){
    failure=e;report.failed=true;report.notes.push({title:'铜桥复核未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(identityRequest){
   try{
    check(identities?.candidate,'请核对器件标识、实际引脚和请求条件');
    const {candidate}=identities;
    save('selected.json',request);unchanged();
    log('重开标识修正副本，对照全部网络、器件、DRC 和制版文件');
    const last=inspect(join(dir,'trial'),meta,candidate,map?laneNets(map):witness,undefined,true,
     checkUnnumbered?{...schematic,checkPins:true}:schematic);
    for(const [k,v] of Object.entries(last.data))save('trial/host-'+k+'.json',JSON.stringify(v));
    unchanged();
    const checked=verifyIdentity(src,data,schematic,request,candidate,last.data),v=checked.verified;
    page('identifiers-checked.html','标识修正结果与仍待复核的引脚',identityPage(checked,v));
    page('schematic-checked.html','修正后严格对照全部引脚',schematicPage(checked.strict));
    save('recheck.json',v);
    report.trial={type:request.action,items:[...new Set([...request.devices,...request.channels].map(t=>t.ref))],
     hash:v.hash,drc:v.after.drc,ratlines:0,identifiers:v,warning:v.warning};
    if(repour)report.notes.push({title:'未重铺',reason:'只变更器件标识，保留原有铜图元和所有铺铜缓存。'});
   }catch(e){
    failure=e;report.failed=true;report.notes.push({title:'标识修正未通过，请勿使用中间文件',reason:message(e)});
   }
  }else if(memoryRequest||clearanceRequest||applyLength){
   try{
    check(repour&&solver&&(applyLength?placement:clearanceRequest?conflict:restore&&equal(request,restore.request.command)),
     '需要求解器、同一工程导出的修复请求，并启用重铺复检');
    const all=laneNets(map);
    save('selected.json',request);unchanged();
    const capture=(tag,board)=>{
     const {data:read}=inspect(join(dir,tag),meta,board,all,undefined,true,schematic);
     for(const [k,v] of Object.entries(read))save(tag+'/host-'+k+'.json',JSON.stringify(v));
     unchanged();
     return read;
    };
    let opened;
    if(applyLength){
     memory=createRequire(import.meta.url)('../../../solver/memory.mjs');
     log('在独立副本测量确认的窗口，重新求解并逐段比对');
     opened=capture('opened',placement.cut);
     restore=lengths.realizeLengths(solver,placement,data,opened,schematic,request);
    }else if(clearanceRequest){
     clear.authorize(conflict,request);
     memory=createRequire(import.meta.url)('../../../solver/memory.mjs');
     log('在独立副本中移除确认的走线段，测量实际断点');
     opened=capture('opened',conflict.cut);
     restore=clear.reroute(solver,conflict,data,opened,schematic,request);
    }
    const {candidate}=restore;
    log('在独立副本上核对各组内存线与既有错误');
    const first=capture('trial',candidate);
    memory.memoryCheckpoint(restore,first);
    log('重铺并提取铜区缓存，重开检查所有内存线、钻孔及制版输出');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
    save('rebuild/repour.json',raw);unchanged();
    const {candidate:isolated}=isolatePours(candidate,saved,raw,true);
    const last=capture('poured',isolated);
    const {verified:v,audit}=applyLength?
     lengths.lengthVerify(placement,restore,opened,schematic,first,saved,raw,isolated,last):clearanceRequest?
     clear.clearanceVerify(conflict,restore,opened,schematic,first,saved,raw,isolated,last):
     memory.memoryVerify(restore,src,data,schematic,candidate,first,saved,raw,isolated,last);
    if(applyLength)page('length-checked.html','核对实际路径、位置和长度偏差',lengths.lengthPage(placement,v));
    else if(clearanceRequest){
     page('clearance-checked.html','逐处对比走线、间距及线长',clear.clearancePage(conflict,v));
     page('lengths.html','在修复版上选择总长或沿用原线长',lengths.lengthPage(lengths.lengthInputs(audit,schematic.digest,v)));
    }
    else page('memory-checked.html','查看内存断点修复与补长复检',memory.memoryPage(restore,v));
    page(clearanceRequest||applyLength?'lanes-checked.html':'lanes.html','查看修复后全部内存线分组',lanePage(isolated,audit));
    if(restore.bus){
     const actual=Object.fromEntries(v.items.map((n,i)=>[n,v.hostLengths[i]]));
     const checked={...restore.bus,banks:restore.bus.banks.map(k=>({...k,actual,ratlines:v.ratlines,drc:v.drc,
      warning:v.warning}))};
     page('memory-banks-checked.html','逐组查看新走线和复检长度',busPage(candidate,request.bundle,checked,
      {command:request,cuts:restore.c.cuts}));
    }
    save('poured/verified.json',v);save('recheck.json',v);
    report.trial={type:request.action,hash:v.hash,drc:v.drc.at(-1),ratlines:v.ratlines.at(-1),
     items:v.items,stages:v.drc,warning:v.warning,memory:v};
   }catch(e){
    failure=e;report.failed=true;report.notes.push({title:applyLength?'长度调整未通过，请勿使用中间文件':clearanceRequest?'走线冲突修复未通过，请勿使用中间文件':'内存断点修复未通过，请勿使用中间文件',reason:message(e)});
   }
  }else if(request?.action==='restore-chip'){
   try{
    check(repour&&chip&&equal(request,chip.request),'芯片还原需选择本次完整复核请求并指定 --repour');
    const {candidate}=chip;
    save('selected.json',request);unchanged();
    log('在独立副本中恢复芯片与附属文字的位置和朝向，保留全部走线与过孔');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
    save('rebuild/repour.json',raw);unchanged();
    const isolated=isolatePours(candidate,saved,raw,true,true).candidate;
    log('重开复核引脚、过孔接触、原有线长与光绘');
    const final=join(dir,'poured');
    const last=inspect(final,meta,isolated,request.anchors.map(p=>p.net),undefined,true,schematic).data;
    for(const [k,v] of Object.entries(last))save('poured/host-'+k+'.json',JSON.stringify(v));
    const reopened=project(final);
    check(reopened.src===isolated,'重开后板图变化');
    const {verified:v,review,scan}=verifyChip(src,data,schematic,request,saved,raw,isolated,last,reopened.schematic);
    if(draftStep)report.afterHoles=holeState(review);
    reopened.unchanged();unchanged();
    save('poured/verified.json',v);save('recheck.json',v);
    page('chip-checked.html','对照恢复后的引脚和铜线',chipPage(chip,v));
    page('copper-checked.html','恢复芯片后的铜区',copperPage(review));
    report.trial={type:request.action,items:[v.ref],hash:v.hash,schematic:scan.summary,chip:v,drc:0,ratlines:0,
     warning:v.warning,poured:v.poured};
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'芯片还原复检未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(request?.action==='place-series'){
   try{
    check(repour&&series?.plans.some(p=>equal(p.request,request)),'须选择本次试算的完整布局与布线方案并指定 --repour');
    const staged=seriesPlan(src,data,schematic,request);
    save('selected.json',request);unchanged();
    log('在布件副本中复核位号、引脚、铜层与飞线');
    const mid=inspect(join(dir,'placed'),meta,staged.placed,witness,undefined,true,schematic).data;
    for(const [k,v] of Object.entries(mid))save('placed/host-'+k+'.json',JSON.stringify(v));
    checkRow(staged,src,data,schematic,mid);
    unchanged();
    log('连接串联电阻两侧信号，在独立工程重铺并重开');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,staged.candidate,undefined,schematic);
    save('rebuild/repour.json',raw);unchanged();
    const isolated=isolatePours(staged.candidate,saved,raw,true,true).candidate;
    const final=join(dir,'poured');
    const last=inspect(final,meta,isolated,request.routes.map(t=>t.net),undefined,true,schematic).data;
    for(const [k,v] of Object.entries(last))save('poured/host-'+k+'.json',JSON.stringify(v));
    const reopened=project(final);
    check(reopened.src===isolated&&reopened.schematic?.digest===schematic.digest,'布局布线副本或原理图已改变');
    const {verified:v,after,review}=verifySeries(src,data,schematic,request,mid,staged.candidate,saved,raw,isolated,last);
    if(draftStep)report.afterHoles=holeState(review);
    reopened.unchanged();unchanged();
    save('poured/verified.json',v);save('recheck.json',v);
    page('series-checked.html','复核已布器件与两侧信号',seriesPage(series,v));
    page('copper-checked.html','布局布线后的铜区',copperPage(review,null,null,v));
    report.trial={type:request.action,items:v.items,hash:v.hash,schematic:after.summary,series:v,drc:0,ratlines:0,
     warning:v.warning,poured:{hash:v.hash,changed:v.repoured,outlines:v.outlines,drc:0,ratlines:0}};
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'布局布线复检未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(['move-vias','route-trees','stitch-plane','wire-signals','escape-vias'].includes(request?.action)){
   const signal=request.action==='wire-signals',tree=request.action==='route-trees',plane=request.action==='stitch-plane';
   const escape=request.action==='escape-vias';
   const label=escape?'联合移孔与改线':signal?'多端信号自动布线':plane?'地网补孔':tree?'整网重布':'移孔';
   try{
    check(repour,label+'需允许在独立工程中重铺并重开复检');
    unchanged();
    if(signal)check(signals?.plans.some(p=>equal(p.request,request)),'自动布线请求未通过当前试算');
    if(tree)check(trees?.plans.some(p=>equal(p.request,request)),'整网请求不在本次试算方案内');
    if(plane)check(stitch&&equal(stitch.request,request),'地网断口或补孔请求与本次检查不符');
    if(escape)check(escapes&&equal(escapes.request,request),'联合移孔范围、邻线或工程变化，请重新复核');
    const joint=signal&&request.engine==='jhh-multi-v2'?signals.plans.find(p=>equal(p.request,request)):null;
    const {candidate}=joint??(escape?escapes.plan:signal?wirePlan(src,data,schematic,request):plane?planePlan(src,data,schematic,request):tree?treePlan(src,data,schematic,request.routes.map(t=>t.net),request):planMoves(src,data,schematic,request));
    save('selected.json',request);
    log(signal?'连接全部选定焊盘，在独立副本中重铺':plane?'补入地网支线和过孔，在独立工程重铺':tree?'仅重布选定整组信号网络，在独立工程重铺':'移开选定过孔、连接两侧走线并在独立工程重铺');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
    save('rebuild/repour.json',raw);unchanged();
    const isolated=isolatePours(candidate,saved,raw,true,true).candidate;
    const nets=plane?[request.net]:[...new Set((tree||signal?request.routes:escape?[...request.moves,...request.detours]:request.moves).map(m=>m.net))];
    log('独立重开，核对过孔、网表、实测平面线长与各层光绘');
    const last=inspect(join(dir,'poured'),meta,isolated,nets,undefined,true,schematic).data;
    for(const [k,v] of Object.entries(last))save('poured/host-'+k+'.json',JSON.stringify(v));
    unchanged();
    const verify=joint?multi.verifyMulti.bind(null,solver):escape?verifyEscapes:signal?verifySignals:plane?verifyPlane:tree?verifyTrees:verifyMoves;
    const {verified:v,after,audit,review,paths}=verify(src,data,schematic,request,candidate,saved,raw,isolated,last);
    if(joint)page('multi-checked.html','逐网核对原线、续布与避让',multi.multiPage([joint],v));
    if(draftStep)report.afterHoles=holeState(review);
    if(escape){
     if(request.detours.some(t=>t.relief))
      page('fanout-checked.html','查看联动改线与实测铜区',escapePage(escapes,review,paths));
     page('copper-checked.html','查看移孔后的铜区',copperPage(review,null));
     page('drills-checked.html','查看剩余孔边关系',drillPage(audit));
    }else if(signal)page('copper-checked.html','查看布线后的铜区',copperPage(review,null,null,v));
    else if(plane)page('copper-checked.html','查看补孔后的铜区',copperPage(review,null,v));
    else page('drills-checked.html',label+'后的孔位复检',drillPage(audit));
    save('poured/verified.json',v);save('recheck.json',v);
    report.trial={type:request.action,items:v.items,hash:v.hash,schematic:after.summary,[escape?'escape':signal?'signals':plane?'plane':tree?'trees':'moves']:v,drc:0,ratlines:0,
     warning:v.warning,poured:{hash:v.hash,changed:v.repoured,outlines:v.outlines,drc:0,ratlines:0}};
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:label+'未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(request?.action==='lock-board-vias'){
   try{
    check(repour&&lock&&equal(lock.request,request),'定版锁孔需逐项确认并指定 --repour');
    unchanged();save('selected.json',request);
    const {candidate,schematic:local}=lock;
    log('在副本中同步封装定义，锁定对应过孔并重铺');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,local);
    save('rebuild/repour.json',raw);unchanged();
    const isolated=isolatePours(candidate,saved,raw,true,true).candidate;
    log('独立重开核对孔位、原理图、光绘及钻孔输出');
    const final=join(dir,'poured');
    const last=inspect(final,meta,isolated,viaProbeNets(b),undefined,true,local).data;
    for(const [k,v] of Object.entries(last))save('poured/host-'+k+'.json',JSON.stringify(v));
    const reopened=project(final);
    check(reopened.src===isolated,'锁孔副本板图已改变');
    const {verified:v,scan,review}=verifyLocked(src,data,schematic,request,saved,raw,isolated,last,reopened.schematic);
    reopened.unchanged();unchanged();
    save('poured/verified.json',v);save('recheck.json',v);
    page('lock-checked.html','查看定版锁孔复检结果',lockPage(lock,v));
    page('copper-checked.html','定版副本铜区',copperPage(review));
    report.trial={type:request.action,items:request.links.map(t=>t.label),hash:v.hash,schematic:scan.summary,
     lockedVias:v,drc:0,ratlines:0,warning:v.warning,poured:v.poured};
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'定版锁孔复检未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(['package-links','restore-via-nets'].includes(request?.action)){
   try{
    const floating=request.action==='restore-via-nets';
    check(packages?.request.action===request.action,'没有已核实的封装过孔或显示请求');
    unchanged();
    const {candidate}=(floating?floatingPlan:packagePlan)(src,data,schematic,request);
    check(!request.changes.length||repour,'修正封装过孔网络需要重铺并重开复检');
    save('selected.json',request);
    let rebuilt;
    if(request.changes.length){
     log('修正选定的封装过孔网络，在独立副本中重建铺铜');
     const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
     save('rebuild/repour.json',raw);unchanged();
     rebuilt={saved,raw,isolated:isolatePours(candidate,saved,raw,true,true).candidate};
    }
    const tag=rebuilt?'poured':'trial',board=rebuilt?.isolated??candidate;
    log('独立重开并核对封装映射、显示字段、钻孔、光绘与飞针记录');
    const last=inspect(join(dir,tag),meta,board,viaProbeNets(parseBoard(board)),undefined,true,schematic).data;
    for(const [k,v] of Object.entries(last))save(tag+'/host-'+k+'.json',JSON.stringify(v));
    unchanged();
    const {verified:v,after,review}=(floating?verifyFloating:verifyPackage)(src,data,schematic,request,candidate,last,rebuilt);
    page('package-checked.html','查看封装复检结果',packagePage({...packages,request},v));
    page('copper-checked.html','复检后的铜区和封装过孔',copperPage(review));
    save(tag+'/verified.json',v);save('recheck.json',v);
    report.trial={type:request.action,items:v.corrected,hash:v.hash,schematic:after.summary,packages:v,
     drc:0,ratlines:0,warning:v.warning,poured:v.poured};
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'封装过孔或显示字段复检未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(request?.action==='rekey-headers'){
   try{
    check(headers&&repour,'排针试验要求完整预览、逐个确认和重铺复核');
    const {candidate,mirror}=headerPlan(src,data,schematic,request);
    const next=mirror?.next??schematic;
    save('selected.json',request);unchanged();
    const capture=(name,text)=>{
     const result=inspect(join(dir,name),meta,text,mirror&&map?laneNets(map):undefined,undefined,true,next).data;
     for(const [k,v] of Object.entries(result))save(name+'/host-'+k+'.json',JSON.stringify(v));
     unchanged();return result;
    };
    log('试验副本移孔，检查图纸、内层铜区和实钻位置');
    const first=capture('trial',candidate);
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,next);
    save('rebuild/repour.json',raw);unchanged();
    const board=isolatePours(candidate,saved,raw,true,true).candidate,last=capture('poured',board);
    const local=mirror?{...formatPair(next,mirror.pages,'poured'),
     ...Object.fromEntries(['trial','rebuild','poured'].map(tag=>[tag,project(join(dir,tag)).schematic]))}:undefined;
    const v=verifyHeaders(src,data,schematic,request,candidate,first,saved,raw,board,last,local);
    const view=senseAudit(board,last,next);
    view.originalHeaders=senseAudit(src,data,schematic).sheets.headers;
    view.headerPreview=headers;view.verified=v;
    page('headers-checked.html','对照重铺后的排针孔位',linkPage(view));
    save('poured/verified.json',v);save('recheck.json',v);report.trial=v;
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'排针试修未通过，禁止使用中间副本',reason:message(e)});
   }
  }else if(request?.action==='recess-mounts'){
   try{
    check(mounts&&repour,'安装孔需要有效的逐孔预览和重铺复核');
    const candidate=mountPlan(src,data,request);
    save('selected.json',request);unchanged();
    const capture=(name,text)=>{
     const result=inspect(join(dir,name),meta,text,undefined,undefined,true).data;
     for(const [k,v] of Object.entries(result))save(name+'/host-'+k+'.json',JSON.stringify(v));
     unchanged();return result;
    };
    log('独立检查退让副本，重铺后核对飞针、光绘及非金属孔');
    const first=capture('trial',candidate);
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate);
    save('rebuild/repour.json',raw);unchanged();
    const board=isolatePours(candidate,saved,raw,true).candidate,last=capture('poured',board);
    const v=verifyMount(src,data,request,candidate,first,saved,raw,board,last);
    page('mount-checked.html','查看退让复核结果',mountPage({...mounts,groups:request.groups},v));
    save('poured/verified.json',v);save('recheck.json',v);
    report.trial={...v,type:request.action,mounts:v.plots};
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'安装孔复核未通过，请勿使用试验副本',reason:message(e)});
   }
  }else if(request?.action==='smd-holes'){
   try{
    check(report.drills?.definitions,'没有通过钻孔核对的零尺寸孔请求');
    unchanged();
    const {candidate}=drillPlan(src,data,schematic,request);
    save('selected.json',request);
    log('在独立副本中核对全部钻孔、焊盘、原理图与制版输出');
    const last=inspect(join(dir,'trial'),meta,candidate,undefined,undefined,true,schematic).data;
    for(const [k,v] of Object.entries(last))save('trial/host-'+k+'.json',JSON.stringify(v));
    unchanged();
    const {after,verified:v}=verifyDrills(src,data,schematic,request,candidate,last);
    page('drills-checked.html','复检后的孔位',drillPage(drillAudit(candidate,last,schematic)));
    save('recheck.json',v);
    report.trial={...v,type:'smd-holes',items:request.groups.flatMap(t=>t.refs),schematic:after.summary};
    if(repour)report.notes.push({title:'未重铺',reason:'无孔字段修正保留原有填充，已对照独立工程输出。'});
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'贴片孔复检未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(request?.action==='restore-pads'){
   try{
    check(padPreview&&equal(request,padPreview.request),'焊盘请求未通过图页、原板或接触证据核对');
    unchanged();
    const {candidate}=padPlan(src,data,schematic,request);
    save('selected.json',request);
    const readBack=(tag,board)=>{
     const next=inspect(join(dir,tag),meta,board,undefined,undefined,true,schematic).data;
     for(const [k,v] of Object.entries(next))save(tag+'/host-'+k+'.json',JSON.stringify(v));
     unchanged();return next;
    };
    log('按已核对的请求修正焊盘网络，在新副本检查双网表、DRC 和飞针变化');
    const last=readBack('trial',candidate);
    const {after,verified:v}=verifyPads(src,data,schematic,request,candidate,last);
    const result={type:'restore-pads',items:v.corrected,hash:v.candidateSha256,drc:v.drc.at(-1),ratlines:0,
     files:v.unchangedFiles,probePins:v.probePins,lines:v.lines,diskOnly:v.diskOnly.length,schematic:v.after,warning:v.warning};
    if(repour&&after.channels.length){
     report.notes.push({title:'未重铺',reason:'原有通道标识差异仍在，请先以修正后的 trial 工程单独核对通道。'});
    }else if(repour){
     log('独立副本重建铺铜，再次打开并检查每个引脚与制版文件');
     const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
     save('rebuild/repour.json',raw);unchanged();
     const isolated=isolatePours(candidate,saved,raw,true,true).candidate;
     const reopened=readBack('poured',isolated);
     const proof=verifyPadPours(src,data,schematic,request,candidate,last,saved,raw,isolated,reopened);
     save('poured/verified.json',proof);
     result.poured=proof;
    }
    unchanged();
    save('recheck.json',v);
    page('schematic-checked.html','复检后的引脚对照',schematicPage(after));
    report.trial=result;
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'焊盘网络修正未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(channels&&(!request||equal(request,channels.request))){
   try{
    unchanged();
    const {candidate}=channels;
    save('selected.json',channels.request);
    log('仅修正 PCB 通道标识，重新打开完整工程核对网表、DRC 和制版输出');
    const last=inspect(join(dir,'trial'),meta,candidate,undefined,undefined,true,schematic).data;
    for(const [k,v] of Object.entries(last))save('trial/host-'+k+'.json',JSON.stringify(v));
    const {after,verified:v}=verifyChannels(src,data,schematic,candidate,last);
    unchanged();
    save('recheck.json',v);
    page('schematic-checked.html','复检后的引脚对照',schematicPage(after));
    report.trial={type:'channels',items:original.channels.map(c=>c.ref),hash:v.candidateSha256,
     drc:v.drc.at(-1),ratlines:v.ratlines.at(-1),files:v.matchedFiles,lines:v.lines,
     diskOnly:v.diskOnly.length,schematic:v.after,warning:v.warning};
    if(repour)report.notes.push({title:'未重铺',reason:'通道标识修正保留全部铜图元和铺铜缓存。'});
   }catch(e){
    failure=e;report.failed=true;
    report.notes.push({title:'通道复检未通过，请勿使用试验文件',reason:message(e)});
   }
  }else if(request?.action==='channels'||schematic&&(!original||original.issues.length||original.channels.length)){
   failure=Error('原理图、网表或通道请求未通过核对，未执行试修');
   report.failed=true;report.notes.push({title:'已阻止修改',reason:failure.message});
  }else if(askedBus&&!bundle){
   failure=Error('总线请求与当前未布网络或板内规则不匹配，未改板');
   report.failed=true;report.notes.push({title:'总线请求已拒绝',reason:failure.message});
  }else if(bundle&&!repour){
   report.notes.push({title:'仅预览布线',reason:'新走线可能与旧铺铜冲突。请在试修时允许重铺，才能得到完整的原生复检结果。'});
  }else if(!req)report.notes.push({title:'未自动改板',reason:'存在未能处理的飞线，或没有满足条件的修改。请复核明细。'});
  else try{
   unchanged();
   if(bundle){
    const {candidate}=bundle,all=laneNets(map);
    save('selected.json',req);
    log('在独立副本中核对新走线、全部过孔和同组网络');
    const capture=(tag,board)=>{
     const item=inspect(join(dir,tag),meta,board,all,undefined,false,schematic);
     compareTrial(board,item.data);
     check(item.data.bus,'缺少原生总线复核结果');
     for(const [k,v] of Object.entries(item.data))save(tag+'/host-'+k+'.json',JSON.stringify(v));
     return item.data;
    };
    const check1=capture('trial',candidate);
    check(summarize(check1.drc,b).ratlines===0,'试布副本仍有飞线');
    unchanged();
    log('重铺独立总线副本并隔离缓存');
    const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
    save('rebuild/repour.json',raw);
    const {candidate:isolated}=isolatePours(candidate,saved,raw,true);
    unchanged();
    log('重开并核查新旧走线、网络长度和重铺前后 DRC');
    const last=capture('poured',isolated);
    const {verified:v,audit}=verifyBundle(src,data,req,candidate,check1,saved,raw,isolated,last);
    unchanged();
    save('recheck.json',v);
    save('poured/verified.json',v);
    page('bus-checked.html','查看原生布线复检',busPage(candidate,req,v));
    page('lanes.html','查看布线后内存分组',lanePage(isolated,audit));
    report.memory={nets:audit.nets,groups:audit.groups.length,outliers:audit.groups.filter(g=>g.finding==='OUTLIER').map(g=>g.id)};
    report.trial={type:'bus',hash:v.candidateSha256,drc:v.drc.at(-1),ratlines:v.ratlines.at(-1),
     items:req.nets,added:v.lines,vias:v.vias,warning:v.warning,preserved:v.preserved,spreadMil:v.nativeSpreadMil,
     stages:v.drc,stale:v.stale,offsetMil:v.measuredOffsetMil,sequence:v.sequence,
     banks:v.banks?.map(g=>({group:g.basis.group,spreadMil:g.nativeSpreadMil,offsetMil:g.measuredOffsetMil})),
     poured:{hash:v.isolatedSha256,outlines:v.outlines,changed:v.changed,drc:v.drc.at(-1),ratlines:v.ratlines.at(-1)}};
   }else{
    const pins=Array.isArray(req.pins);
    const type=pins?'rounds':'terminals';
    const {candidate,report:preview}=pins?normalizeRounds(src,data,req):repairTerminals(src,data,req);
    check(preview.candidateSha256===sha(candidate),'试算指纹不一致');
    if(!pins&&preview.jobs.some(t=>t.holeNote)){
     for(const t of preview.jobs.filter(t=>t.holeNote))check(plots?.contacts.get(t.pad)?.net===t.net,'需要顶层光绘、钻孔和飞针共同确认特殊焊盘');
    }
    if(!pins&&request)page('selected.html','查看本次选定的补线',terminalPage(src,data,req,preview,plots?.contacts));
    save('selected.json',req);
    log('已生成试验方案，正在另开离线副本复检');
    const final=inspect(join(dir,'trial'),meta,candidate,undefined,undefined,pins||!!plots,schematic);
    compareTrial(candidate,final.data);
    for(const [key,value] of Object.entries(final.data))save('trial/host-'+key+'.json',JSON.stringify(value));
    const result=pins?recheckRounds(src,data,req,candidate,final.data):recheckTerminals(src,data,req,candidate,final.data);
    if(!pins&&plots){
     result.plots=verifyPlots(plots,candidate,final.data,result);
     result.warning='独立重开已复检，并核对外层补线、钻孔和飞针。尚未重铺或验证回流路径、时序及电气性能。';
    }
    unchanged();
    const after=summarize(final.data.drc,b);
    save('recheck.json',result);
    report.trial={type,hash:sha(candidate),drc:after.drc,ratlines:after.ratlines,warning:result.warning,
     items:pins?req.pins:req.jobs.map(j=>j.net),files:result.matchedFiles,added:result.added,plots:result.plots};
    if(repour){
     if(pins||after.ratlines||!result.plots){
      report.notes.push({title:'已跳过重铺',reason:'需要已核对制版文件且无剩余飞线的补线副本。'});
     }else{
      log('重铺独立副本，核对保存结果并隔离缓存');
      const {saved,raw}=rebuild(join(dir,'rebuild'),meta,candidate,undefined,schematic);
      save('rebuild/repour.json',raw);
      const {candidate:isolated}=isolatePours(candidate,saved,raw,true);
      unchanged();
      log('重新打开保留原库的重铺副本，检查飞线、规则和制版文件');
      const reopened=inspect(join(dir,'poured'),meta,isolated,undefined,undefined,true,schematic);
      compareTrial(isolated,reopened.data);
      for(const [key,value] of Object.entries(reopened.data))save('poured/host-'+key+'.json',JSON.stringify(value));
      const checkup=recheckTerminalPours(candidate,final.data,saved,raw,isolated,reopened.data,true);
      const afterPlots=verifyPlots(plots,isolated,reopened.data,{...result,candidateSha256:sha(isolated)});
      const ids=[data,final.data,reopened.data].map(d=>d.net.value.target.parentProjectUuid);
      check(new Set([...ids,raw.value.target.parentProjectUuid]).size===4,'需要四个独立工程');
      check(checkup.changed>0,'没有检测到铺铜缓存更新');
      save('poured/verified.json',{...checkup,plots:afterPlots});
      report.trial.poured={hash:sha(isolated),outlines:checkup.outlines,changed:checkup.changed,
       drc:checkup.unchangedDRC,ratlines:checkup.ratlines,plots:afterPlots};
      report.trial.warning='补线与重铺副本均已重开复检。仍需复核封装、回流路径、时序及电气性能。';
     }
    }
   }
  }catch(e){
   delete report.trial;
   failure=e;
   report.failed=true;
   report.notes.push({title:'修复未通过，请勿使用试验文件',reason:message(e)});
  }
 }
 unchanged();
 save('report.json',report);
 save('index.html',dashboard(report));
 log('HOLD · 仅供复核 '+join(dir,'index.html'));
 if(failure)throw failure;
 return {dir,report};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [input,...args]=process.argv.slice(2);
  check(input,'用法  node agent.mjs 工程路径 [--out 新目录] [--route-blank | --space-stitches --repour | --trial | --request 文件.json | --draft [--connect-only]] [--repour] [--solver 程序] [--constraints 条件.json] [--length-targets 长度表.json] [--reference-layer 相邻地铜层ID]');
  const opts={log:console.log};
  while(args.length){
   const k=args.shift();
   if(k==='--trial'&&!opts.request&&!opts.trial)opts.trial=true;
   else if(k==='--route-blank'&&!opts.routeBlank)opts.routeBlank=true;
   else if(k==='--space-stitches'&&!opts.spaceStitches)opts.spaceStitches=true;
   else if(k==='--draft'&&!opts.draft)opts.draft=true;
   else if(k==='--connect-only'&&!opts.connectOnly)opts.connectOnly=true;
   else if(k==='--repour'&&!opts.repour)opts.repour=true;
   else if(k==='--out'&&args.length&&!opts.out)opts.out=args.shift();
   else if(k==='--solver'&&args.length&&!opts.solver)opts.solver=resolve(args.shift());
   else if(k==='--reference-layer'&&args.length&&!Object.hasOwn(opts,'referenceLayer'))opts.referenceLayer=Number(args.shift());
   else if(k==='--length-targets'&&args.length&&!Object.hasOwn(opts,'lengthTargets'))opts.lengthTargets=json(args.shift());
   else if(k==='--constraints'&&args.length&&!Object.hasOwn(opts,'constraints'))opts.constraints=json(args.shift());
   else if(k==='--request'&&args.length&&!opts.request&&!opts.trial){
    opts.request=json(args.shift());
    check(opts.request&&typeof opts.request==='object','需要修改请求');
   }else throw Error('参数错误 '+k);
  }
  runAgent(input,opts);
 }catch(e){console.error(message(e));process.exitCode=1}
}
