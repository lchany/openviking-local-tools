import {createHash} from 'node:crypto'
export const hash=s=>createHash('sha256').update(s).digest('hex')
const day=86400000
const review={constraint:90,decision:90,success:180,failure:90,handoff:7}
const life={progress:1/48,observation:7}
const kinds=['preference',...Object.keys(review),...Object.keys(life)]
const fixed=new Set(['preference','constraint','decision'])
const safe=/^[\p{L}\p{N}][\p{L}\p{N}._+-]{0,63}$/u
export function validateScope(scope){
 if(typeof scope!=='string'||scope.split('/').length!==4||!scope.split('/').every(x=>safe.test(x)))throw Error('Require project/repo/environment/version')
 return scope
}
export const sensitive=/(?:\b(?:bearer|basic)\s+\S{6,}|(?:api[_-]?key|secret|passw(?:or)?d|token|密码|令牌|密钥)["'\s]*[:=：]\s*\S+|-----BEGIN .*PRIVATE KEY|\bsk-[a-z0-9_-]{12,}|https?:\/\/[^/\s]+:[^/\s]+@)/i
const iso=t=>{if(typeof t!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(Z|[+-]\d\d:\d\d)$/.test(t)||!Number.isFinite(Date.parse(t))||new Date(t.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)!==t.slice(0,10))throw Error('Invalid effective time');return new Date(t).toISOString()}
export function normalize(x){
 const {key,kind,source,agent,action='set'}=x
 if(typeof key!=='string'||!safe.test(key)||!kinds.includes(kind)||typeof agent!=='string'||!safe.test(agent))throw Error('Invalid identity')
 if(!['set','revoke','archive','pending'].includes(action)||!['user','customer','verified','inference'].includes(source))throw Error('Invalid action/source')
 if(action!=='pending'&&(source==='inference'||((fixed.has(kind)||action==='revoke')&&!['user','customer'].includes(source))))throw Error('Requires explicit decision')
 const r={scope:validateScope(x.scope),key,kind,source,agent,action,effective:iso(x.effective)}
 for(const k of ['value','evidence','retry','attempts','next']){
  if(k!=='value'&&x[k]===undefined)continue
  if(typeof x[k]!=='string'||!x[k].trim()||x[k].length>800||sensitive.test(x[k])||/[\x00-\x08\x0b-\x1f]/.test(x[k]))throw Error('Missing, oversized or sensitive field: '+k)
  r[k]=x[k].trim()
 }
 if(/^(好的?|收到|谢谢|继续|ok|yes|明白了?)[。!！]?$/i.test(r.value))throw Error('Not durable information')
 if(action==='set'&&((['failure','success','handoff'].includes(kind)&&!r.evidence)||(kind==='failure'&&!r.retry)||(kind==='handoff'&&(!r.attempts||!r.next))))throw Error('Missing evidence, retry criteria or handoff fields')
 if(x.expires)r.expires=iso(x.expires)
 if(life[kind])r.expires=new Date(Math.min(Date.parse(r.effective)+life[kind]*day,r.expires?Date.parse(r.expires):Infinity)).toISOString()
 if(r.expires&&r.expires<=r.effective)throw Error('Invalid expiry')
 if(sensitive.test(Object.values(r).join(' ')))throw Error('Sensitive record')
 return r
}
const identity=r=>JSON.stringify([r.scope,r.kind,r.key])
const meaning=r=>JSON.stringify([r.action,r.value,r.evidence,r.attempts,r.next,r.retry,r.expires])
export const recordId=r=>hash(JSON.stringify({...r,agent:undefined}))
export function resolve(rows,now=Date.now()){
 const out=[],seen=new Set()
 for(const group of Object.values(Object.groupBy(rows,identity))){
  let newest=null,values=new Set()
  for(const r of group.sort((a,b)=>b.effective.localeCompare(a.effective))){
   const id=recordId(r)
   if(seen.has(id))continue
   seen.add(id)
   let status='ACTIVE'
   if(r.action==='pending'||Date.parse(r.effective)>now)status='PENDING'
   else{
    newest??=r.effective
    if(newest!==r.effective)status='SUPERSEDED'
    else if(values.has(meaning(r)))continue
    else{
     values.add(meaning(r))
     if(r.action==='revoke')status='REVOKED'
     else if(r.action==='archive')status='ARCHIVED'
     else if(Date.parse(r.expires)<=now)status='EXPIRED'
    }
   }
   out.push({...r,id,status,reviewDue:!!review[r.kind]&&now-Date.parse(r.effective)>review[r.kind]*day})
  }
  if(values.size>1)for(const r of out)if(r.effective===newest&&identity(r)===identity(group[0])&&r.action!=='pending')r.status='CONFLICT'
 }
 return out
}
export function plan(rows,r,now=Date.now()){
 const prev=rows.filter(x=>identity(x)===identity(r))
 if(prev.some(x=>recordId(x)===recordId(r)))return 'SKIP'
 if(r.action==='pending')return 'PENDING'
 const latest=prev.filter(x=>x.action!=='pending'&&Date.parse(x.effective)<=now).sort((a,b)=>b.effective.localeCompare(a.effective))[0]
 if(!latest)return 'ADD'
 if(latest.effective>r.effective)return 'STALE'
 if(latest.effective===r.effective)return meaning(latest)===meaning(r)?'SKIP':'CONFLICT'
 if(meaning(latest)===meaning(r)&&latest.source===r.source&&!r.expires&&resolve(prev,now).some(x=>x.status==='ACTIVE'))return 'SKIP'
 return r.action==='revoke'?'REVOKE':r.action==='archive'?'ARCHIVE':'SUPERSEDE'
}
export const budgets={simple:0,edit:450,code:850,resume:1600,debug:2200,history:3200}
export const cost=x=>Math.ceil(Buffer.byteLength(JSON.stringify(x))/2)
export function select(rows,{scope,mode='code',query='',now=Date.now(),key,part,display}){
 validateScope(scope)
 if(!Object.hasOwn(budgets,mode))throw Error('Unknown mode')
 const budget=part===undefined?budgets[mode]:budgets.history
 const items=[],overflow=[],omitted=[],conflicts=[]
 let estimatedTokens=0
 const all=resolve(rows.filter(x=>x.scope===scope&&(!key||key===x.key)),now)
 // An explicit field read bypasses ranking, never validity or conflict checks.
 if(part!==undefined){
  if(!key||typeof part!=='string'||!/^([a-z]+)\.(value|evidence|next|attempts|retry)$/.test(part)||['history','simple'].includes(mode))throw Error('Invalid detail')
  const [kind,field]=part.split('.')
  if(!kinds.includes(kind))throw Error('Invalid kind')
  const matches=all.filter(x=>x.kind===kind)
  if(matches.some(x=>x.status==='CONFLICT'))conflicts.push(kind+':'+key)
  const r=matches.find(x=>x.status==='ACTIVE')
  if(r&&r[field]!==undefined){
   const item={scope,key,kind,id:r.id,status:r.status,effective:r.effective,source:r.source,reviewDue:r.reviewDue,[field]:r[field]}
   estimatedTokens=cost(item)
   if(estimatedTokens>budget)throw Error('Detail over budget')
   items.push(item)
  }
  return {items,conflicts,overflow,estimatedTokens,budget,part}
 }
 const terms=[...new Set(query.toLowerCase().match(/[a-z0-9_.+-]+|[\u4e00-\u9fff]/g))]
 const priority=r=>fixed.has(r.kind)?100:r.kind==='handoff'&&mode==='resume'?60:r.kind==='failure'&&['debug','code','resume'].includes(mode)?30:0
 const score=r=>priority(r)+Math.min(20,terms.filter(t=>[r.key,r.value,r.evidence,r.retry].join(' ').toLowerCase().includes(t)).length)+(r.evidence?4:0)-(r.reviewDue?5:0)
 for(const r of all.sort((a,b)=>score(b)-score(a)||b.effective.localeCompare(a.effective))){
  if(r.status==='CONFLICT'&&!conflicts.includes(r.kind+':'+r.key))conflicts.push(r.kind+':'+r.key)
  if(r.status!=='ACTIVE'&&mode!=='history')continue
  const n=cost(display?display(r):r)
  if(estimatedTokens+n>budget){
   if(!overflow.includes(r.key))overflow.push(r.key)
   if(omitted.length<12)omitted.push({kind:r.kind,key:r.key,status:r.status})
   continue
  }
  items.push(r);estimatedTokens+=n
 }
 return {items,conflicts,overflow,omitted,estimatedTokens,budget}
}
