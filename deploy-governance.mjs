import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual as equal} from 'node:util'
import {client,pool,home} from './client.mjs'
import {hash} from './policy.mjs'
import {groups,oneOff,cases,report} from './governance-plan.mjs'
const root=os.homedir(),ov=path.join(root,'.openviking'),cli=path.join(ov,'project-policy'),src=import.meta.dirname
const snap=path.join(ov,'governance-backup-v1'),marker=path.join(snap,'manifest.json')
const base=path.join(root,'.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin')
const {resolveConfig}=await import(pathToFileURL(path.join(base,'config.mjs')))
const {buildContextSearchBody}=await import(pathToFileURL(path.join(base,'shared/recall-core.mjs')))
const read=p=>fs.readFileSync(p,'utf8')
const check=(flag,reason)=>{if(!flag)throw Error(reason)}
const ledger=JSON.parse(read(path.join(src,'governed.json'))).rows
check(equal(ledger,JSON.parse(JSON.stringify(report.rows))),'Review plan mismatch')
const exclusions=[...groups.flatMap(g=>g.slice(1)),oneOff]
const action=process.argv[2]
if(action==='rollback'&&fs.existsSync(path.join(ov,'gateway-backup-v1/installed.json')))throw Error('Restore gateway layer first')
const files=['governed.json','legacy-governance.mjs','store.mjs'].map(f=>path.join(cli,f))
files.push(path.join(ov,'ovcli.conf'))
const state=()=>files.map(p=>fs.existsSync(p)?read(p):null)
const checks=a=>a.map(s=>s===null?null:hash(s))
const before=state()
const atomic=(p,s)=>{
 if(s===null){fs.unlinkSync(p);return}
 const tmp=p+'.ov-new-'+process.pid
 fs.writeFileSync(tmp,s,{flag:'wx',mode:0o600})
 fs.renameSync(tmp,p)
}
function change(target,post){
 const done=[]
 try{
  for(const i of files.keys()){
   check(state()[i]===before[i],'Concurrent edit')
   atomic(files[i],target[i]);done.push(i)
  }
  check(equal(state(),target),'Write mismatch')
  post()
 }catch(e){
  for(const i of done.reverse())if(state()[i]===target[i])atomic(files[i],before[i])
  throw e
 }
}
const has=fs.existsSync(marker)
const active=has?JSON.parse(read(marker)):null
const old=has?[null,null,read(path.join(snap,'store.before.mjs')),before[3].replace(active.insert,'')]:before
if(has){
 check(equal(checks(before),active.post),'Installed files changed; refusing overwrite')
 check(equal(checks(old),active.pre),'Restoration mismatch')
}
if(action==='rollback'){
 check(has,'No active deployment')
 change(old,()=>fs.renameSync(marker,path.join(snap,'rolled-back-'+Date.now()+'.json')))
 console.log('Prior layer restored. No remote writes.')
 process.exit(0)
}
check(['plan','apply','verify'].includes(action),'Use plan, apply, verify or rollback')
if(action==='verify')check(has,'Not active')
const original=JSON.parse(old[3])
check(original.plugin.dsh&&!Object.hasOwn(original.plugin.dsh,'recallExcludeUris'),'Unexpected override')
const c=client(),prefs=await c.list(home+'/memories/preferences',{recursive:true})
const uri=new Map(prefs.filter(x=>!x.isDir).map(x=>[hash(x.uri).slice(0,14),x.uri]))
await pool([...groups.flat(),oneOff],3,async ref=>{
 check(uri.has(ref),'Missing preference '+ref)
 check(hash(await c.read(uri.get(ref)))===ledger[ref].body,'Changed preference '+ref+'; re-evaluate instead of suppressing')
})
const oldEx=original.plugin.recallExcludeUris||[]
const newEx=[...new Set([...oldEx,...exclusions.map(i=>uri.get(i))])]
check(newEx.length===oldEx.length+exclusions.length&&newEx.length<=200,'Unexpected exclusion count')
const insert='\n      "recallExcludeUris": '+JSON.stringify(newEx)+','
const next=old[3].replace(/"dsh"\s*:\s*\{/,x=>x+insert)
original.plugin.dsh.recallExcludeUris=newEx
check(equal(JSON.parse(next),original),'Unexpected configuration drift')
const target=[...files.slice(0,3).map(p=>read(path.join(src,path.basename(p)))),next]
const assertEffective=()=>check(equal(resolveConfig().recallExcludeUris,newEx),'DSH settings not resolved')
if(has){assertEffective();check(equal(before,target),'Deployed source drift')}
const queryTests=[]
const cfg=resolveConfig()
for(const [i,query] of cases.entries()){
 const result={}
 for(const [side,excludeUris] of [['before',oldEx],['after',newEx]]){
  const body=buildContextSearchBody(cfg,{excludeUris})
  const response=await c.api('/api/v1/search/search',{},{...body,query,query_expansion:'off',rewrite:false})
  const matches=response.entries.map(x=>hash(x.uri).slice(0,14))
  result[side]={sameTopic:matches.filter(x=>groups[i].includes(x)).length,preferred:matches.includes(groups[i][0]),redundant:matches.filter(x=>exclusions.includes(x)).length}
 }
 queryTests.push(result)
}
console.log(JSON.stringify({preferences:uri.size,oldExclusions:oldEx.length,newExclusions:newEx.length,queryTests},null,2))
check(queryTests.every(r=>r.after.sameTopic===1&&r.after.preferred&&r.after.redundant===0),'Representative failed recall, do not apply')
if(!has&&action==='apply'){
 check(before[0]===null&&before[1]===null,'Existing governance files detected')
 const manifest=JSON.parse(read(path.join(ov,'policy-backup-v1/manifest.json')))
 check(manifest.hashes[7]===hash(before[2])&&manifest.hashes.at(-1)===hash(before[3]),'Prior policy changed')
 fs.mkdirSync(snap,{recursive:true})
 atomic(path.join(snap,'store.before.mjs'),before[2])
 change(target,()=>{assertEffective();atomic(marker,JSON.stringify({pre:checks(old),post:checks(target),insert}))})
 console.log('Applied. Remote source documents untouched.')
}
if(has)console.log('Readback, original fingerprints and rollback checks passed.')
