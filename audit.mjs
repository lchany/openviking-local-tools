// Read-only. Do not persist contents, URIs or credentials.
import {client,pool,home} from './client.mjs'
import {createHash} from 'node:crypto'
const {api,list,read}=client()
const hash=x=>createHash('sha256').update(x).digest('hex')
const stats=await api('/api/v1/stats/memories')
const out={time:new Date().toISOString(),version:(await api('/health')).version,stats:{counts:stats.by_category,total:stats.total_memories,staleness:stats.staleness,activity:stats.hotness_distribution},categories:{},examples:[]}
const records=[]
const governance=process.argv.includes('--govern')
if(governance&&!process.argv.includes('--full'))throw Error('Use --full with --govern')
if(governance)out.evidence={}
out.review={temporary:[],changes:[],multipleProjects:[],versionChecks:[]}
for(const k of ['preferences','entities','events']){
 const path=home+'/memories/'+k
 let a=await list(path,{recursive:true,show_all_hidden:true})
 if(k==='events'){
  const leaves=a.filter(x=>x.isDir&&x.rel_path.split('/').length===3)
  a=a.concat(...await pool(leaves,3,x=>list(x.uri,{show_all_hidden:true})))
 }
 const files=[...new Map(a.filter(x=>!x.isDir).map(x=>[x.uri,x])).values()]
 const visible=files.filter(x=>!x.name.startsWith('.')&&x.name.endsWith('.md')).sort((a,b)=>hash(a.uri).localeCompare(hash(b.uri)))
 const sample=visible.slice(0,k==='preferences'||process.argv.includes('--full')?visible.length:240)
 const counts=out.categories[k]={listed:files.length,documents:visible.length,hidden:files.filter(x=>x.name.startsWith('.')).length,requested:sample.length,read:0,errors:0,short:0,temporaryIndicators:0,changeIndicators:0,multipleProjects:0}
 const results=await pool(sample,4,async x=>{
  try{
   const t=await read(x.uri)
   if(typeof t!=='string'||!t.trim())throw Error('empty')
   const s=t.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
   if(s.length<40)counts.short++
   if(/\bpid\b|临时目录|当前进度|当前进程|正在运行|正在训练|队列位置/.test(s))counts.temporaryIndicators++
   if(/已废弃|不再使用|已替代|改为|已撤销|失效|已更正|切换为/.test(s))counts.changeIndicators++
   if(new Set(s.match(/\b(?:examplea|exampleb|examplec|exampled|examplee)\b/g)).size>1)counts.multipleProjects++
   const id=hash(x.uri).slice(0,14)
   if(/\bpid\b|临时目录|当前进度|当前进程|正在运行|正在训练|队列位置/.test(s))out.review.temporary.push(id)
   if(/已废弃|不再使用|已替代|改为|已撤销|失效|已更正|切换为/.test(s))out.review.changes.push(id)
   if(new Set(s.match(/\b(?:examplea|exampleb|examplec|exampled|examplee)\b/g)).size>1)out.review.multipleProjects.push(id)
   const versions=new Map()
   for(const [,component,v] of s.matchAll(/\b(cann|pytorch|python|torch|cuda|openviking|vllm)\b[\s:=v版号本_-]{0,8}(\d+\.\d+(?:\.\d+)?)/g)){
    if(!versions.has(component))versions.set(component,new Set())
    versions.get(component).add(v)
   }
   if([...versions.values()].some(set=>set.size>1))out.review.versionChecks.push(id)
   if(governance){
    const projects=[...new Set(s.match(/\b(?:examplea|exampleb|examplec|exampled|examplee)\b/g)||[])].sort()
    const date=k==='events'?x.uri.split('/events/').at(-1).split('/').slice(0,3).join('-'):null
    out.evidence[id]={k,body:hash(t),folder:hash(x.uri.slice(0,x.uri.lastIndexOf('/'))).slice(0,16),
     date:date&&/^\d{4}-\d\d-\d\d$/.test(date)?date:null,modified:x.modTime.slice(0,10),length:t.length,
     projects,explicitPast:/已(?:被取代|废弃|撤销|失效|淘汰)|不再(?:使用|有效|适用)|仅供历史|已停止使用|superseded/.test(s),
     durable:/必须|禁止|不要|不能|应当|不得|约定|始终|要求|偏好|长期|原则|默认|始终|优先/.test(s),
     evidence:/复现|回退|修复|根因|原因|解决方案|验证通过|注意事项|失败原因|排查|经验|规避|方案对比/.test(s),
     live:/\bpid\s*[:=：#是为]?\s*\d+|当前(?:进度|进程|队列)|正在(?:运行|训练)|队列位置/.test(s),
     mixedVersions:[...versions].filter(([,v])=>v.size>1).map(([c])=>c)}
   }
   counts.read++
   return {k,id,s}
  }catch(e){counts.errors++;if(counts.errors===1)console.error(k,e.name,e.status||'read/process error');return null}
 })
 records.push(...results.filter(Boolean))
}
const same=new Map(),inverted=new Map(),unique=[]
let exact=0,near=0
for(const r of records){
 const h=hash(r.s)
 if(same.has(h)){exact++;out.examples.push([same.get(h),r.id,'exact']);continue}
 same.set(h,r.id)
 const s=r.s.replace(/\s/g,'')
 if(s.length<40)continue
 const grams=new Set()
 for(let i=0;i+4<=s.length;i++)grams.add(s.slice(i,i+4))
 const hits=new Map()
 for(const g of grams)for(const j of inverted.get(g)||[])hits.set(j,(hits.get(j)||0)+1)
 for(const [j,n] of hits){
  const b=unique[j],score=n/(grams.size+b.size-n)
  if(score>=.85){near++;out.examples.push([b.id,r.id,Number(score.toFixed(3))])}
 }
 for(const g of grams){if(!inverted.has(g))inverted.set(g,[]);inverted.get(g).push(unique.length)}
 unique.push({id:r.id,size:grams.size})
}
for(const a of Object.values(out.review))a.sort()
out.quality={read:records.length,exactExtra:exact,nearPairs:near,method:'SHA256(uri) sorted sample, NFKC lowercase whitespace normalization, distinct 4-gram Jaccard >= 0.85, min 40 nonspace characters'}
console.log(JSON.stringify(out,null,2))
if(Object.values(out.categories).some(c=>c.errors))process.exitCode=2
