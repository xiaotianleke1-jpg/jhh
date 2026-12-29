// JLCEDA rewrites the *intermediate* manifest on save. Check the
// board bindings and allow only the observed serialization changes.
// Both deliverable and reopened manifests still have to match byte for byte.
import {isDeepStrictEqual as eq} from 'node:util'

export function savedManifestMatches(source,saved){
 if(source===saved)return true
 const a=JSON.parse(source.replace(/^\uFEFF/,'')),b=JSON.parse(saved.replace(/^\uFEFF/,''))
 if(typeof a.config!=='string'||a.default_sheet!==''||!b.default_sheet||b.config?.defaultSheet!==b.default_sheet||
    !eq(b.config,{defaultSheet:b.default_sheet,settings:{}}))return false
 const settings=a.config.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line.slice(line.indexOf('||')+2).replace(/\|$/,'')))
 if(settings.filter(t=>t.defaultSheet===b.default_sheet).length!==1)return false
 for(const key of ['config','default_sheet']){delete a[key];delete b[key]}
 if(!a.profile||!b.profile)return false
 for(const group of ['pcbs','schematics']){
  for(const [id,v] of Object.entries(a.profile[group]??{})){
   const u=b.profile[group]?.[id]
   if(!u||u.uuid!==v.uuid||v.uuid!==id||typeof u.updateTime!=='number'||typeof u.version!=='string')return false
   for(const key of ['version','updateTime']){delete u[key];delete v[key]}
   if(group==='pcbs'&&v.zIndex===null&&!Object.hasOwn(u,'zIndex'))delete v.zIndex
  }
 }
 for(const key of ['simSchematics','simulations']){
  if(!Object.hasOwn(a.profile,key)&&eq(b.profile[key],{}))delete b.profile[key]
 }
 // Saving an offline copy can replace the author profile with an anonymous
 // local ID. Never publish either the original or local author fields.
 if(typeof b.profile.owner?.uuid!=='string'||!eq(Object.keys(b.profile.owner),['uuid']))return false
 delete a.profile.owner;delete b.profile.owner
 return eq(a,b)
}
