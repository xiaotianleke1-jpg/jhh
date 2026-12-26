// Offline, constrained 45-degree corner tuning. Never modify rules or apply in place.
import {parseBoard,lineDistance} from './copper.mjs';
import {hit} from './features.mjs';
import {trackDistance} from './arcs.mjs';
import {pairScan} from './pairs.mjs';
const check=(v,msg)=>{if(!v)throw Error(msg)};
const eq=(a,b)=>a.every((x,i)=>x===b[i]);
const len=s=>Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1]);
const end=(s,p)=>eq(s.a,p)?s.b:eq(s.b,p)?s.a:null;
const round=x=>+x.toFixed(8);
const edge=(a,b)=>trackDistance(a,b,lineDistance)-a.r-b.r;
function corner(board,lines,mid,extra,clearance){
  const [a,b]=[mid.a,mid.b];
  if(Math.abs(a[0]-b[0])<1e-5||Math.abs(Math.abs(a[0]-b[0])-Math.abs(a[1]-b[1]))>1e-7)return;
  const changed=new Map(),axes=[];
  for(const [p,q] of [[a,b],[b,a]]){
    const around=lines.filter(s=>s!==mid&&s.layer===mid.layer&&end(s,p));
    if(around.length!==1)return;
    const s=around[0],outer=end(s,p),axis=outer[0]===p[0]?1:0;
    if(outer[1-axis]!==p[1-axis]||(outer[axis]-p[axis])*(q[axis]-p[axis])>=0||s.r!==mid.r)return;
    const step=extra/(2-Math.SQRT2);
    if(len(s)-step<2*s.r||Math.abs(p[axis]-q[axis])+step<2*s.r)return;
    const to=[...p];to[axis]=round(p[axis]+Math.sign(outer[axis]-p[axis])*step);
    axes.push(axis);
    for(const orig of [s,mid]){
      if(orig.value.locked!==false||orig.value.groupId||orig.value.partitionId||board.lockedLayers.has(orig.layer))return;
      changed.set(orig,{...(changed.get(orig)??orig),[eq(orig.a,p)?'a':'b']:to});
    }
  }
  if(axes[0]===axes[1]||changed.size!==3)return;
  const rules={clearanceMil:clearance,keepoutMarginMil:clearance,edgeMarginMil:clearance};
  let margin=Infinity;
  for(const [old,s] of changed){
    for(const f of board.features)if(hit(s,f,rules,lineDistance,true)!==undefined)return;
    for(const f of board.guards)if(hit(s,f,rules,lineDistance,true)!==undefined)return;
    for(const t of board.arcs)if(t.layer===s.layer&&edge(s,t)<clearance-1e-6)return;
    for(const t of board.shapes){
      if(changed.has(t)||(!t.via&&s.layer!==t.layer))continue;
      if(t.net===s.net&&[s.a,s.b].some(p=>end(t,p)&&end(old,p)))continue;
      const r=s.r+Math.max(10,clearance);
      if(t.right<Math.min(s.a[0],s.b[0])-r||t.left>Math.max(s.a[0],s.b[0])+r||
        t.high<Math.min(s.a[1],s.b[1])-r||t.low>Math.max(s.a[1],s.b[1])+r)continue;
      const gap=edge(s,t);
      if(gap<clearance-1e-6||gap<Math.min(clearance+1,edge(old,t))-1e-6)return;
      margin=Math.min(margin,gap);
    }
  }
  return {changed,margin,stepMil:round(extra/(2-Math.SQRT2)),net:mid.net,cornerId:mid.id};
}
export function tunePairs(source,raw,request){
  const board=parseBoard(source),host=raw?.value,probe=host?.before;
  check(!board.guardFailures.length&&!board.unsupportedArcNets.size,'存在无法确定范围的铜弧或避让轮廓');
  check(request?.sha256===board.digest&&request.acceptIgnored===board.ignored.length&&
    request.acceptDeleted===board.deleted,'请核对原板指纹和未覆盖记录数量');
  const {names,clearanceMil,maxStepMil}=request;
  check(Array.isArray(names)&&names.length>0&&names.length<=8&&new Set(names).size===names.length&&
    names.every(n=>typeof n==='string'&&n.trim())&&Number.isFinite(clearanceMil)&&clearanceMil>0&&
    Number.isFinite(maxStepMil)&&maxStepMil>0&&maxStepMil<=5,'需要指定差分对、间距和最多 5 mil 的端点位移');
  check(raw.ok===true&&host?.action==='inspect'&&host.target?.uuid===board.uuid&&host.target.documentType===3&&
    probe?.passed===false&&probe.active==='active'&&probe.ratlines?.length===0&&Array.isArray(probe.details),'需匹配本板、启用飞线且零飞线的原生检查结果');
  const errors=probe.details.filter(d=>d.name==='Differential Pair Error').flatMap(d=>d.list.flatMap(g=>g.list));
  const edits=[],rows=[...board.rows],windows=[];
  for(const name of names){
    const pair=pairScan(board,{name}).pairs[0],nets=[pair.positive,pair.negative];
    check(!pair.issues.length&&pair.nearest?.gapMil>=clearanceMil&&pair.legs[0].vias===pair.legs[1].vias&&
      nets.every(n=>!board.nets.get(n).equalLengthGroupName&&!board.lengthGroups.some(g=>g.nets.includes(n))),'差分拓扑、间距或等长组不支持 '+name);
    const found=errors.filter(e=>e.objs?.length===2&&nets.every(n=>e.objs.includes(n)));
    const err=found[0]?.explanation,data=err?.errData;
    check(found.length===1&&err.param?.type==='DifferentPairLengthError'&&data?.net_P===nets[0]&&data.net_N===nets[1]&&
      data.toleranceUnit==='mil'&&data.toleranceScope===0&&data.unableComputeDelay===false&&
      [data.value_P,data.value_N].every((v,i)=>Number.isFinite(v)&&Math.abs(v*10-pair.legs[i].lengthMil)<1e-5),
      '缺少一致的原生零容差差分长度报告 '+name);
    const diff=(data.value_P-data.value_N)*10;
    check(Math.abs(diff)>1e-5&&Math.abs(diff)/(2-Math.SQRT2)<=maxStepMil,'超出调节范围 '+name);
    const options=[];
    for(const [i,net] of nets.entries()){
      const lines=board.shapes.filter(s=>s.net===net&&!s.via);
      for(const s of lines){
        const trial=corner(board,lines,s,i?-diff:diff,Math.max(clearanceMil,pair.nearest.gapMil));
        if(trial)options.push(trial);
      }
    }
    const best=options.sort((a,b)=>b.margin-a.margin)[0];
    check(best,'未找到间距合格的独立 45 度拐角 '+name);
    const {changed,...summary}=best;
    for(const [s,t] of changed){
      check(!windows.some(u=>u.layer===t.layer&&edge(u,t)<clearanceMil),'修改范围相互影响');
      const row=rows[s.index],value={...s.value,startX:t.a[0],startY:t.a[1],endX:t.b[0],endY:t.b[1]};
      rows[s.index]=row.slice(0,row.indexOf('||')+2)+JSON.stringify(value)+'|'+(row.endsWith('\r')?'\r':'');
    }
    windows.push(...changed.values());
    edits.push({...summary,name,before:pair.skewMil,gapBefore:pair.nearest.gapMil,ids:[...changed.keys()].map(s=>s.id)});
  }
  const candidate=rows.join('\n'),after=parseBoard(candidate);
  for(const edit of edits){
    const p=pairScan(after,{name:edit.name}).pairs[0];
    check(!p.issues.length&&p.skewMil<=1e-6&&p.nearest.gapMil>=edit.gapBefore,'复测不合格 '+edit.name);
    Object.assign(edit,{after:p.skewMil,gapAfter:p.nearest.gapMil});
  }
  return {candidate,report:{status:'HOLD',sha256:board.digest,candidateSha256:after.digest,edits,
    ignored:board.ignored.length,deleted:board.deleted,warning:'仅生成离线对照副本。必须重开复测原生 DRC、飞线和铺铜，核对网表、时序、参考平面与阻抗。'}};
}
