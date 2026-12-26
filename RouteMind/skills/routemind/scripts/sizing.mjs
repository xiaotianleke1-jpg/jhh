// Size limits for global and direct NET selectors. Only enable conversion when
// a JLCEDA PCB netlist independently provides a matching track-rule scale.
const requireData=(ok,msg)=>{if(!ok)throw Error(msg);};
const supported=['TRACK','RADIUS'];
const pos=n=>Number.isFinite(n)&&n>0;
const validKey=(name)=>typeof name==='string'&&name.trim();
export function sizing(board,physics){
  const definitions={TRACK:new Map(),RADIUS:new Map()},defaults={},selectors=new Map();
  let active=false,ambiguous=false;
  for(const row of board.rows){
    if(!row.trim())continue;
    const offset=row.indexOf('||'),head=JSON.parse(row.slice(0,offset).trim());
    const raw=row.slice(offset+2).trim().replace(/\|$/,'');
    if(!raw)continue;
    if(head.type==='DOCHEAD'){active=JSON.parse(raw).docType==='PCB';continue;}
    if(!active||!['RULE','RULE_SELECTOR'].includes(head.type))continue;
    const key=JSON.parse(head.id),v=JSON.parse(raw);
    requireData(Array.isArray(key)&&key[0]===head.type,'规则键值无效');
    if(head.type==='RULE'){
      const [,kind,name]=key;
      if(!supported.includes(kind))continue;
      requireData(validKey(name)&&!definitions[kind].has(name),'同名规则重复');
      definitions[kind].set(name,v.ruleContext);
      if(v.ruleState==='DEFAULT'){
        requireData(!defaults[kind],'多条默认规则 '+kind);
        defaults[kind]=name;
      }
    }else{
      const [,scope]=key;
      if(!Array.isArray(scope)||scope[0]!=='NET'||scope.length!==2){
        if(supported.some(type=>v.ruleKeyValue?.[type]!=null))ambiguous=true;
        continue;
      }
      requireData(!selectors.has(scope[1]),'重复的选网规则');
      selectors.set(scope[1],v);
    }
  }
  if(!definitions.TRACK.size&&!definitions.RADIUS.size&&!ambiguous&&!selectors.size)return ()=>null;
  requireData(!ambiguous,'分组或区域规则需要人工核对');
  const track=name=>{
    const t=definitions.TRACK.get(name)?.track;
    requireData(t?.isOpen===true&&t.content?.length===1&&t.content[0].layerId===1,
      '仅支持适用全部层的单组线宽规则 '+name);
    const {stroMin,stroDef,stroMax}=t.content[0];
    requireData([stroMin,stroDef,stroMax].every(pos)&&stroMin<=stroDef&&stroDef<=stroMax,'工程线宽规则无效');
    return [stroMin,stroDef,stroMax];
  };
  const calibrated=name=>{
    const values=track(name),w=physics?.[name],st=w?.strokeValue?.['1'];
    requireData(w&&w.name===name&&w.unit==='mm'&&w.isDefault===(name===defaults.TRACK)&&
      st&&Object.keys(w.strokeValue).length===1,'缺少同工程 PCB 网表的毫米线宽参照 '+name);
    const mm=[st.min,st.default,st.max];
    const scales=[1,10].filter(x=>values.every((v,i)=>pos(mm[i])&&Math.abs(v*x*0.0254-mm[i])<0.00001));
    requireData(scales.length===1,'网表线宽与工程单位无法互相验证');
    return scales[0];
  };
  const scale=calibrated(defaults.TRACK);
  return (net,width,via)=>{
    const selector=selectors.get(net);
    requireData(!selector?.parent,'存在继承规则 '+net);
    const rule=kind=>{
      const name=selector?.ruleKeyValue?.[kind]??defaults[kind];
      requireData(validKey(name)&&definitions[kind].has(name),'规则缺失或包含多层选择器 '+net+' '+kind);
      return name;
    };
    const trackRule=rule('TRACK');
    requireData(calibrated(trackRule)===scale,'线宽规则单位不一致');
    const [min,,max]=track(trackRule).map(n=>n*scale);
    requireData(width>=min&&width<=max,net+' 线宽超出 '+trackRule+' 的 '+min+' 至 '+max+' mil');
    const result={net,scale,trackRule,minWidthMil:min,maxWidthMil:max};
    if(via){
      const viaRule=rule('RADIUS'),v=definitions.RADIUS.get(viaRule);
      const [lo,hi,drillLo,drillHi]=[v.minRadius,v.maxRadius,v.minInner,v.maxInner].map(r=>2*r*scale);
      requireData([lo,hi,drillLo,drillHi].every(pos)&&lo<=hi&&drillLo<=drillHi,'过孔规则无效');
      requireData(via.diameterMil>=lo&&via.diameterMil<=hi&&via.holeMil>=drillLo&&via.holeMil<=drillHi,
        net+' 不满足 '+viaRule+'，外径 '+lo+' 至 '+hi+' mil，钻孔 '+drillLo+' 至 '+drillHi+' mil');
      Object.assign(result,{viaRule,minDiameterMil:lo,maxDiameterMil:hi,minHoleMil:drillLo,maxHoleMil:drillHi});
    }
    return result;
  };
}
