import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {isDeepStrictEqual} from 'node:util'
import {pathToFileURL} from 'node:url'
import {hash} from './policy.mjs'
import {settings} from './filters.mjs'
const root=os.homedir(),cli=path.join(root,'.openviking/project-policy')
const dsh=path.join(root,'.dsh'),codex=path.join(root,'.codex')
const config=path.join(root,'.openviking/ovcli.conf')
const here=import.meta.dirname
const text=p=>fs.readFileSync(p,'utf8')
const source=n=>text(path.join(here,n))
const base=path.join(dsh,'profiles/desktop/node_modules/@openviking/dsh-memory-plugin')
const {resolveConfig}=await import(pathToFileURL(path.join(base,'config.mjs')))
const {compileInputFilters}=await import(pathToFileURL(path.join(base,'shared/input-filters.mjs')))
const fields=['recallQueryFilters','captureFilters','captureToolMaxChars']
const block='## OpenViking 项目记忆与交接\n\n- 先确认项目、仓库、环境和版本。使用 ov-project-memory 查询并核实记录来源、时效和冲突。\n- 只在授权后保存已确认且有变化的事实，写入前预检，提交后回读。不归档敏感信息或对话原文。\n'
const name='ov-project-memory'
const skillPaths=[path.join(codex,'skills'),path.join(dsh,'skills'),'D:/example-hermes/skills'].map(p=>path.join(p,name,'SKILL.md'))
const paths=[path.join(codex,'AGENTS.md'),path.join(dsh,'AGENTS.md'),...skillPaths,...['policy.mjs','client.mjs','store.mjs','ov.mjs','SKILL.md'].map(f=>path.join(cli,f)),config]
const snapshot=path.join(root,'.openviking','policy-backup-v1')
const manifest=path.join(snapshot,'manifest.json')
const safe=(b,msg)=>{if(!b)throw Error(msg)}
const has=p=>fs.existsSync(p)
function atomic(p,body){
 const tmp=p+'.ov-stage-'+process.pid
 fs.mkdirSync(path.dirname(p),{recursive:true})
 fs.writeFileSync(tmp,body,{flag:'wx',mode:0o600})
 fs.renameSync(tmp,p)
}
const before=paths.map(p=>has(p)?text(p):null)
const original=before.at(-1)
const current=resolveConfig()
function verify(){
 const next=resolveConfig()
 const expected=settings(next)
 for(const f of fields)safe(isDeepStrictEqual(next[f],expected[f]),'DSH ignored '+f)
 for(const f of fields.slice(0,2))safe(!compileInputFilters(next[f]).errors.length,'Bad filter')
 for(const f of ['recallMaxTokens','scoreThreshold','profileTokenBudget','recallDedupTurns','recallLimit'])safe(next[f]===current[f],'Setting changed')
 console.log(JSON.stringify({capture:next.captureFilters.length,query:next.recallQueryFilters.length,toolCap:next.captureToolMaxChars,threshold:next.scoreThreshold,max:next.recallMaxTokens}))
}
const cmd=process.argv[2]
const gatewayBackup=path.join(root,'.openviking','gateway-backup-v1')
if(has(path.join(gatewayBackup,'installed.json'))){
 safe(cmd==='verify','Run gateway-install.mjs rollback before editing lower layers')
 const installed=JSON.parse(text(path.join(gatewayBackup,'installed.json')))
 for(const [i,e] of installed.entries.entries()){
  const slot=paths.findIndex(p=>path.resolve(p)===path.resolve(e.p))
  if(slot<0)continue
  safe((before[slot]===null?null:hash(before[slot]))===e.after,'Gateway file drift')
  before[slot]=text(path.join(gatewayBackup,'original-'+i))
  safe(hash(before[slot])===e.before,'Base backup mismatch')
 }
}
const governanceFile=path.join(root,'.openviking','governance-backup-v1','manifest.json')
if(has(governanceFile)){
 safe(cmd==='verify','Run deploy-governance.mjs rollback before base edits')
 const patch=JSON.parse(text(governanceFile))
 const affected=[path.join(cli,'governed.json'),path.join(cli,'legacy-governance.mjs'),paths[7],config]
 safe(affected.every((p,i)=>hash(text(p))===patch.post[i]),'Governance file drift')
 before[7]=text(path.join(root,'.openviking','governance-backup-v1','store.before.mjs'))
 before[before.length-1]=before.at(-1).replace(patch.insert,'')
}
if(has(manifest)){
 const m=JSON.parse(text(manifest))
 safe(m.hashes.length===paths.length&&before.every((s,i)=>s!==null&&hash(s)===m.hashes[i]),'Local edits detected; do not overwrite')
 const restored=before.map((s,i)=>i<2?text(path.join(snapshot,i+'.md')):i===paths.length-1?s.replace(m.insert,''):null)
 safe(restored.every((s,i)=>(s===null?null:hash(s))===m.pre[i]),'Rollback mismatch')
 if(cmd==='rollback'){
  for(const i of [1,0,paths.length-1,...paths.map((_,i)=>i).slice(2,-1)]){
   if(restored[i]===null)fs.unlinkSync(paths[i]);else atomic(paths[i],restored[i])
  }
  fs.renameSync(manifest,path.join(snapshot,'rolled-back-'+Date.now()+'.json'))
  console.log('Restored original configuration and removed only unmodified installed files')
 }else{verify();console.log('Local files match installed checksums; rollback verified in memory')}
}else{
 safe(['plan','install'].includes(cmd),'Use plan | install | verify | rollback')
 safe(before.slice(2,-1).every(v=>v===null),'Refusing to overwrite an existing tool')
 safe(before[0]&&before[1]&&!before[0].includes(block)&&!before[1].includes(block),'Review AGENTS before editing')
 const parsed=JSON.parse(original)
 safe(!('dsh' in parsed.plugin),'Existing DSH overrides require manual merge')
 const cfg=settings(current)
 const layer=Object.fromEntries(fields.map(f=>[f,cfg[f]]))
 const insert='\n    "dsh": '+JSON.stringify(layer,null,2).replaceAll('\n','\n    ')+','
 const modified=original.replace(/"plugin"\s*:\s*\{/,s=>s+insert)
 parsed.plugin.dsh=layer
 safe(isDeepStrictEqual(JSON.parse(modified),parsed),'Config changed unexpectedly')
 const old='仅对新增或变化的已确认事实及时用 OpenViking 的 remember 保存'
 safe(before[1].includes(old),'DSH guidance changed')
 const replacement='已确认的结构化项目决定按下方交接规则保存，其他新增或变化的长期事实用 OpenViking 的 remember 保存，同一事实不双写'
 const after=[before[0].trimEnd()+'\n\n'+block,before[1].replace(old,replacement).trimEnd()+'\n\n'+block,...paths.slice(2,-1).map(p=>source(path.basename(p))),modified]
 for(const f of fields.slice(0,2))safe(!compileInputFilters(layer[f]).errors.length,'Bad filter')
 console.log('Preflight OK: two guidance files, three skills, shared CLI, scoped DSH filters')
 if(cmd==='install'){
  fs.mkdirSync(snapshot,{recursive:true})
  for(const i of [0,1])atomic(path.join(snapshot,i+'.md'),before[i])
  const m={pre:before.map(s=>s===null?null:hash(s)),hashes:after.map(hash),insert}
  const done=[]
  try{
   for(const i of [...paths.map((_,i)=>i).slice(2),0,1]){
    const p=paths[i]
    safe((has(p)?text(p):null)===before[i],'Concurrent change')
    atomic(p,after[i]);done.push(i)
    safe(text(p)===after[i],'Write mismatch')
   }
   verify()
   atomic(manifest,JSON.stringify(m))
   console.log('Installed')
  }catch(err){
   for(const i of done.reverse())if(text(paths[i])===after[i]){
    if(before[i]===null)fs.unlinkSync(paths[i]);else atomic(paths[i],before[i])
   }
   throw err
  }
 }
}
