import fs from 'node:fs'
const get=name=>JSON.parse(fs.readFileSync(new URL(name,import.meta.url),'utf8'))
const inv=get('inventory.json'),old=get('review.json')
// Local review decisions must never enter version control.
export const {groups,oneOff,cases}=get('governance-settings.json')
if(!Array.isArray(groups)||!groups.length||groups.length!==cases?.length||!oneOff)throw Error('Local review required')
const candidate=x=>new Set([...Object.values(x.review).flat(),...x.examples.flatMap(([a,b])=>[a,b])])
if(Object.values(inv.categories).some(x=>x.errors||x.documents!==x.read)||Object.keys(inv.evidence).length!==inv.quality.read)throw Error('Incomplete audit')
const previously=candidate(old),now=candidate(inv)
if(previously.difference(now).size)throw Error('Review candidate drift')
const extra=new Set(groups.flat().filter(i=>!now.has(i)))
const rows={},covered={}
for(const [main,...copies] of groups){
 const r=inv.evidence[main]
 if(!r||r.k!=='preferences')throw Error('Missing preference')
 for(const i of copies){
  if(!inv.evidence[i]||inv.evidence[i].folder!==r.folder)throw Error('Scope mismatch')
  covered[i]=main
 }
}
const near=new Set(inv.examples.filter(([a,b])=>inv.evidence[a].k==='events'&&inv.evidence[b].k==='events').flatMap(([a,b])=>[a,b]))
for(const id of [...now,...extra].sort()){
 const x=inv.evidence[id]
 const flags=[]
 if(x.projects.length>1)flags.push('cross-project')
 if(x.mixedVersions.length)flags.push('multiple-versions')
 if(x.live)flags.push('runtime')
 else if(inv.review.temporary.includes(id))flags.push('temporary-mention')
 if(x.explicitPast)flags.push('past-mention')
 if(inv.review.changes.includes(id))flags.push('change-mention')
 if(near.has(id))flags.push('distinct-event')
 const historical=x.k==='events'&&x.date&&Date.parse(inv.time)-Date.parse(x.date+'T23:59:59Z')>86400000
 let action='reference'
 if(id===oneOff)action='task-history'
 else if(covered[id])action='alias'
 else if(groups.some(g=>g[0]===id))action='representative'
 else if(x.k==='preferences')action='retain-preference'
 else if(x.projects.length>1)action='scope-check'
 else if(x.mixedVersions.length)action='version-check'
 else if(historical&&x.live)action='historical-state'
 else if(x.explicitPast||flags.includes('change-mention'))action='change-check'
 else if(x.k==='events')action='event-evidence'
 rows[id]={body:x.body,category:x.k,action,flags,representative:covered[id],date:x.date??undefined}
}
const counts=a=>Object.fromEntries(Object.entries(Object.groupBy(a,x=>x)).map(([k,v])=>[k,v.length]))
const report={snapshot:inv.time,prior:previously.size,candidates:now.size,extra:extra.size,actions:counts(Object.values(rows).map(r=>r.action)),signals:counts(Object.values(rows).flatMap(r=>r.flags)),rows}
if(import.meta.main)console.log(JSON.stringify(report,null,2))
export {report}
