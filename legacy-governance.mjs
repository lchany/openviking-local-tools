import {hash,sensitive} from './policy.mjs'
import {pool} from './client.mjs'
import fs from 'node:fs'
const ledger=JSON.parse(fs.readFileSync(new URL('governed.json',import.meta.url),'utf8')).rows
export async function screen(c,candidates,mode,rows=ledger){
 const held=[],accepted=[],warnings=[]
 const matches=await pool(candidates,3,async x=>{
  if(!x.uri||x.level!==2)return null
  const id=hash(x.uri).slice(0,14),r=rows[id]
  if(!r)return null
  if(!/^viking:\/\/(?:user\/[^/]+|~)\/memories\/(?:events|entities|preferences)\//.test(x.uri)||x.uri.includes('..'))return {id,reason:'scope-unverified'}
  let t
  try{t=await c.read(x.uri)}catch{return {id,reason:'unverified'}}
  if(typeof t!=='string'||hash(t)!==r.body)return {id,reason:'changed'}
  const reasons=new Set()
  if(['alias','task-history','historical-state','scope-check'].includes(r.action))reasons.add(r.action)
  if(r.flags.includes('cross-project'))reasons.add('scope-check')
  // A document comparing versions may be useful for troubleshooting, but not a default setting.
  if(r.flags.includes('multiple-versions')&&mode!=='debug')reasons.add('version-check')
  return {id,r,reasons:[...reasons]}
 })
 for(const [i,x] of candidates.entries()){
  const m=matches[i]
  if(!m){accepted.push(x);continue}
  if(m.reason){warnings.push({ref:m.id,reason:m.reason});continue}
  if(m.reasons.length&&mode!=='history'){held.push({ref:m.id,reason:m.reasons});continue}
  if(sensitive.test(String(x.abstract||'')))continue
  accepted.push({...x,governance:{use:'evidence-only',date:m.r.date,checks:[...new Set([m.r.action,...m.r.flags])]}})
 }
 return {accepted,held,warnings}
}
