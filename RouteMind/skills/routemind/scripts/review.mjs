import {readFileSync} from 'node:fs';
import {audit,parseBoard,protectedRoute,validateRules} from './copper.mjs';
import {isDeepStrictEqual} from 'node:util';
import {lengths} from './length.mjs';

export function review(source,input,candidate,evidence,plan,layout){
  const rules=validateRules(input),b=parseBoard(source),scan=audit(b,rules);
  const c=candidate===undefined?null:parseBoard(candidate);
  if(c&&b.uuid!==c.uuid)throw Error('无法叠加不同 PCB');
  if(layout&&(!c||layout.source!==b.digest||layout.sha256!==c.digest))throw Error('布局复核的工程指纹不匹配');
  if(c&&!layout&&!isDeepStrictEqual(c.features,b.features))throw Error('焊盘或边界不匹配，移动器件请使用 review-layout');
  let native;
  if(evidence){
    const {host,format}=evidence;
    if(!c||host.sha256!==c.digest||format.sha256!==c.digest||host.uuid!==b.uuid||
        (!layout&&!isDeepStrictEqual(c.features,b.features)))throw Error('候选指纹、焊盘或边界不匹配');
    const channels=board=>{
      const entries=new Map();
      for(const row of board.rows){
        if(!row.includes('"COMPONENT"'))continue;
        const i=row.indexOf('||'),h=JSON.parse(row.slice(0,i)),text=row.slice(i+2).trim().replace(/\|$/,'');
        if(h.type==='COMPONENT'&&text)entries.set(h.id,JSON.parse(text).attrs?.['Channel ID']);
      }
      return entries;
    };
    const before=channels(b),after=channels(c);
    const edits=[...after].filter(([id,value])=>before.has(id)&&value!==before.get(id))
      .map(([id,to])=>({id,from:before.get(id),to}));
    native={edits,format:format.summary,complete:format.complete,sha256:c.digest,
      passed:host.passed,errors:host.violations.length,ratlines:host.ratlines,active:host.active,
      pins:host.pins,pads:host.physicalPads,nc:host.nc,components:host.components,pageCount:host.pageCount,
      differences:host.channels.length+host.issues.length,unsupported:host.unsupported.length,
      hold:format.status!=='FORMAT_ONLY'||host.status==='HOLD'};
  }
  const shapes=board=>{
    const segments=lengths(board);
    return [...board.shapes,...board.arcs].map(s=>({
    points:s.points,arcLength:s.arcLength,
    id:s.id,net:s.net,layer:s.layer,a:s.a,b:s.b,r:s.r,hole:s.via?s.value.holeDiameter/2:0,
    outside:segments.get(s.id)?.outside,
    blocked:protectedRoute(board,s,rules)||s.value.locked!==false||!!s.value.partitionId||!!s.value.groupId,
    changed:c&&(s.type==='ARC'?!isDeepStrictEqual(b.arcs.find(t=>t.id===s.id),c.arcs.find(t=>t.id===s.id)):
      b.rows[b.items.get(s.id)?.index]!==c.rows[c.items.get(s.id)?.index])
    }));
  };
  if(plan&&(plan.request.sha256!==b.digest||candidate!==undefined||plan.request.allowRebuild?.length))
    throw Error('预览需要相同原板及未授权的初始任务');
  const visible=board=>[...board.features,...board.guards.map(g=>({...g,label:g.reason}))];
  const data={id:b.uuid,hash:b.digest,native,plan,layout,trialFeatures:layout?visible(c):undefined,
    base:shapes(b),trial:c?shapes(c):null,features:visible(b),
    unsupported:b.unsupported,featureCounts:scan.features,
    issues:scan.issues,ignored:scan.ignored.length,after:c?audit(c,rules).issues.length:null};
  const page=readFileSync(new URL('./review.html',import.meta.url),'utf8');
  return page.replace('/*BOARD_DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
}
