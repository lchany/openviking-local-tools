import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
const root=os.homedir(),ov=path.join(root,'.openviking'),app=path.join(ov,'gateway'),backup=path.join(ov,'gateway-backup-v1'),stamp=path.join(backup,'installed.json')
const profile=path.join(root,'.dsh/profiles/desktop'),stage=fs.existsSync(path.join(backup,'preflight'))?path.join(backup,'preflight'):path.join(root,'.dsh/profiles/ov-prepare-20261224')
const deps=path.join(root,'.dsh/dsh-runtimes/dsh-primary-runtime/dependencies')
const node=path.join(app,'runtime/node.exe'),pn=path.join(deps,'pnpm/bin/pnpm.mjs')
const old=path.join(ov,'project-policy')
const codex=path.join(root,'.codex'),dsh=path.join(root,'.dsh')
const read=p=>fs.readFileSync(p,'utf8')
const digest=data=>createHash('sha256').update(data).digest('hex')
const check=(ok,why)=>{if(!ok)throw Error(why)}
const fileHash=p=>fs.existsSync(p)?digest(fs.readFileSync(p)):null
const local=f=>path.join(import.meta.dirname,f)
const resources=['resources.json','resources.mjs','ascend.json','ascend.mjs']
const files=[...resources,'client.mjs','policy.mjs','store.mjs','legacy-governance.mjs','governed.json','ov.mjs','gateway.mjs','server.mjs','bindings.json','SKILL.md']
const skillNames=[path.join(codex,'skills/ov-project-memory/SKILL.md'),path.join(dsh,'skills/ov-project-memory/SKILL.md'),path.join(old,'SKILL.md')]
const hermes='D:/example-hermes/skills/ov-project-memory/SKILL.md',agents=path.join(dsh,'AGENTS.md'),patch=path.join(profile,'cordis.patch.yml')
const toml=path.join(codex,'config.toml'),hooks=path.join(codex,'hooks.json')
const pkg=path.join(profile,'package.json'),lock=path.join(profile,'pnpm-lock.yaml'),server=path.join(app,'server.mjs')
const extra='\n[mcp_servers.ov_gateway]\ncommand = '+JSON.stringify(node)+'\nargs = ['+JSON.stringify(server)+', "mcp"]\nstartup_timeout_sec = 12\ntool_timeout_sec = 45\n'
const toggle='- id: hermes-evolve'
const onDisk=p=>read(p).includes('\r\n')?'\r\n':'\n'
const off=toggle+onDisk(patch)+'  disabled: true'
const cmd=process.argv[2]
const command=/\s/.test(node)?'"'+node+'" "'+server+'" hook':node+' "'+server+'" hook'
const hookDefinition=JSON.stringify({description:'OpenViking governed recall for scoped prompts. No transcript capture.',hooks:{UserPromptSubmit:[{hooks:[{type:'command',command,timeout:7,statusMessage:'Checking scoped memory'}]}]}},null,2)+'\n'
const atomic=(p,data)=>{
 fs.mkdirSync(path.dirname(p),{recursive:true})
 const tmp=p+'.stage-'+process.pid
 fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});fs.renameSync(tmp,p)
}
function installPackage(){
 const p=spawnSync(path.join(deps,'node/bin/node.exe'),[pn,'install','--frozen-lockfile','--prefer-offline','--ignore-scripts','--fetch-retries=1'],{cwd:profile,encoding:'utf8',windowsHide:true,timeout:120000})
 if(p.status!==0){
  console.error((p.stdout+p.stderr).match(/ERR_PNPM_[A-Z_]+/g)||['package install error'])
  throw Error('DSH package refresh failed')
 }
}
const diff=(m)=>m.entries.filter(e=>fileHash(e.p)!==e.after).map(e=>path.basename(e.p))
// Only verify the original bytes here. Full uninstall still requires exact file hashes.
function sharedAddition(e){
 const marker=new Map([[toml,'[mcp_servers.codegraph]'],[patch,'- insert:\n    - id: mcp-server-codegraph'],[agents,'## 本机代码导航']]).get(e.p)
 if(!marker||!fs.existsSync(e.p))return false
 let s=read(e.p)
 if(e.p===toml){
  const header="[hooks.state.'"+hooks+":user_prompt_submit:0:0']"
  s=s.replace(/^\[hooks\.state\.[^\r\n]+\]\r?\ntrusted_hash = "sha256:[a-f0-9]{64}"\r?\n\r?\n/m,x=>x.startsWith(header)?'':x)
 }
 const start=s.indexOf('\n\n'+marker)
 if(start>=0){
  if(/ov_gateway|openviking-memory-runtime|hermes-evolve|hooks\.state/i.test(s.slice(start)))return false
  s=s.slice(0,start)
 }
 return digest(s)===e.after
}
// Core maintenance may preserve unrelated client updates without adopting new hashes.
function unchangedIntegration(p){
 if(!process.argv.includes('--core-only')||!['verify','refresh-core','rollback-core'].includes(cmd))return false
 if(p===toml){
  const t=read(p).replaceAll('\r\n','\n')
  const section=t.match(/^\[mcp_servers\.ov_gateway\]\n(?:[^\[\n].*(?:\n|$))*/gm)
  return section?.length===1&&section[0].trim()===extra.trim()
 }
 if(p===pkg||p===lock){
  const spec='file:../../plugins/ov-gateway-adapter'
  return JSON.parse(read(pkg)).dependencies?.['@openviking/dsh-memory-plugin']===spec&&read(lock).includes(spec)
 }
 return false
}
function verify(m){
 const changed=m.entries.filter(e=>fileHash(e.p)!==e.after)
 const unknown=changed.filter(e=>!sharedAddition(e)&&!unchangedIntegration(e.p))
 check(!unknown.length,'Changed since install: '+unknown.map(e=>path.basename(e.p)).join(','))
 if(changed.length)console.log('Preserved client additions outside gateway baseline:',changed.map(e=>path.basename(e.p)).join(', '))
 check(!fs.existsSync(hermes)&&read(patch).includes(off),'retirement check failed')
 check(fileHash(path.join(profile,'node_modules/@openviking/dsh-memory-plugin/shared/agent-hook-runtime.mjs'))===m.adapter,'Plugin drift')
}
function refreshCore(m,restore){
 verify(m)
 const baseline=fileHash(stamp)
 const targets=['client.mjs','policy.mjs','store.mjs','gateway.mjs','ov.mjs','server.mjs','bindings.json','SKILL.md'].map(f=>path.join(app,f)).concat(skillNames)
 const snapshot=path.join(backup,'core-'+Date.now())
 if(restore)check(/^core-\d+$/.test(m.coreBackup||''),'Missing core backup')
 const previous=restore?path.join(backup,m.coreBackup):null
 const old=restore?JSON.parse(read(path.join(previous,'hashes.json'))):[]
 const modules=resources.map(f=>path.join(app,f))
 if(!restore)targets.push(...modules)
 else if(old.length>=targets.length&&old.length<=targets.length+modules.length)targets.push(...modules.slice(0,old.length-targets.length))
 if(restore)check(old.length===targets.length,'Unexpected backup shape')
 const batch=targets.map((p,i)=>{
  let entry=m.entries.find(e=>e.p===p)
  if(!entry&&!restore&&modules.includes(p)&&!fs.existsSync(p)){
   entry={p,before:null,after:null}
   m.entries.push(entry)
  }
  const prior=fs.existsSync(p)?fs.readFileSync(p):null
  check(entry&&(prior?digest(prior):null)===entry.after,'Unexpected core file')
  const remove=restore&&modules.includes(p)&&old[i]===null&&entry.before===null
  const data=remove?null:fs.readFileSync(restore?path.join(previous,String(i)):local(path.basename(p)))
  const after=data?digest(data):null
  if(restore)check(after===old[i],'Corrupt core backup')
  return {entry,prior,data,after}

 })
 if(batch.every(x=>x.entry.after===x.after))return console.log('Core unchanged')
 if(!restore){
  fs.mkdirSync(snapshot)
  batch.forEach((x,i)=>{if(x.prior)atomic(path.join(snapshot,String(i)),x.prior)})
  atomic(path.join(snapshot,'hashes.json'),JSON.stringify(batch.map(x=>x.entry.after)))
  if(/^core-\d+$/.test(m.coreBackup||''))atomic(path.join(snapshot,'parent.txt'),m.coreBackup)
  m.coreBackup=path.basename(snapshot)
 }else{
  const parent=path.join(previous,'parent.txt')
  if(fs.existsSync(parent)){
   const name=read(parent)
   check(/^core-\d+$/.test(name)&&name!==m.coreBackup&&fs.existsSync(path.join(backup,name,'hashes.json')),'Invalid backup parent')
   m.coreBackup=name
  }else delete m.coreBackup
 }
 const done=[]
 const write=(p,b)=>b===null?fs.unlinkSync(p):atomic(p,b)
 // Install dependencies first, remove only those introduced by our own upgrade last.
 if(!restore)batch.sort((a,b)=>modules.indexOf(b.entry.p)-modules.indexOf(a.entry.p))
 try{
  for(const x of batch){
   if(x.entry.after===x.after)continue
   check(fileHash(x.entry.p)===x.entry.after,'Concurrent core edit')
   write(x.entry.p,x.data)
   x.entry.after=x.after
   done.push(x)
  }
  verify(m)
  check(fileHash(stamp)===baseline,'Concurrent manifest edit')
  atomic(stamp,JSON.stringify(m,null,2))
 }catch(err){
  for(const x of done.reverse())if(fileHash(x.entry.p)===x.entry.after)write(x.entry.p,x.prior)
  throw err
 }
 console.log(restore?'Gateway core restored':'Gateway core updated, backup '+m.coreBackup)
}
function undo(m){
 check(diff(m).length===0,'Manual edits detected; refusing rollback')
 for(const [i,e] of m.entries.entries()){
  if(e.before===null)continue
  const b=e.p===toml?read(toml).slice(0,-extra.length):e.p===patch?read(patch).replace(off,toggle):fs.readFileSync(path.join(backup,'original-'+i))
  check(digest(b)===e.before,'Restore mismatch')
 }
 for(const [i,e] of m.entries.entries()){
  if(e.before===null)continue
  atomic(e.p,e.p===toml?read(toml).slice(0,-extra.length):e.p===patch?read(patch).replace(off,toggle):fs.readFileSync(path.join(backup,'original-'+i)))
 }
 installPackage()
 for(const e of m.entries)if(e.before===null&&e.after&&fileHash(e.p)===e.after)fs.unlinkSync(e.p)
 fs.renameSync(stamp,path.join(backup,'restored-'+Date.now()+'.json'))
 console.log('Previous client configurations restored')
}
if(fs.existsSync(stamp)){
 const m=JSON.parse(read(stamp))
 if(cmd==='refresh-hook'){
  check(!diff(m).length,'Concurrent edits detected')
  const e=m.entries.find(x=>x.p===hooks)
  const prior=read(hooks)
  try{atomic(hooks,hookDefinition);e.after=fileHash(hooks);atomic(stamp,JSON.stringify(m,null,2))}
  catch(err){atomic(hooks,prior);throw err}
 }else if(cmd==='refresh-core'||cmd==='rollback-core'){
  refreshCore(m,cmd==='rollback-core')
 }else if(cmd==='rollback')undo(m)
 else{
  verify(m)
  console.log('Gateway and adapters match installation; previous standalone skill absent and evolve disabled.')
 }
 process.exit(0)
}
check(['plan','install'].includes(cmd),'Expected plan or install')
check(!fs.existsSync(app)&&!fs.existsSync(hooks)&&!read(toml).includes('[mcp_servers.ov_gateway]')&&!/^\[hooks/m.test(read(toml)),'Pre-existing configuration needs merge')
check(read(patch).split(toggle).length===2&&!read(patch).includes(off),'Unexpected DSH profile')
const previous=JSON.parse(read(path.join(ov,'policy-backup-v1/manifest.json')))
check(fileHash(hermes)===previous.hashes[4]&&fileHash(agents)===previous.hashes[1],'Prior rules changed')
const mod=path.join(profile,'node_modules/@openviking/dsh-memory-plugin')
check(JSON.parse(read(path.join(mod,'package.json'))).version==='1.0.9','Unexpected upstream version')
const adapter=fileHash(path.join(stage,'node_modules/@openviking/dsh-memory-plugin/shared/agent-hook-runtime.mjs'))
check(adapter&&adapter===fileHash(path.join(dsh,'plugins/ov-gateway-adapter/shared/agent-hook-runtime.mjs')),'Staging mismatch')
const manifest=JSON.parse(read(pkg)),next=JSON.parse(read(path.join(stage,'package.json')))
manifest.dependencies['@openviking/dsh-memory-plugin']='file:../../plugins/ov-gateway-adapter'
check(JSON.stringify(manifest)===JSON.stringify(next),'Unrelated package changes')
next.dsh.profile.bundles=next.dsh.profile.bundles.filter(x=>x!=='dsh-hermes-evolve')
const updates=new Map()
for(const f of files)updates.set(path.join(app,f),fs.readFileSync(local(f)))
updates.set(node,fs.readFileSync(path.join(deps,'node/bin/node.exe')))
updates.set(path.join(app,'runtime/LICENSE'),fs.readFileSync(path.join(deps,'node/LICENSE')))
updates.set(pkg,JSON.stringify(next,null,2)+'\n')
updates.set(lock,fs.readFileSync(path.join(stage,'pnpm-lock.yaml')))
updates.set(patch,read(patch).replace(toggle,off))
const guidance=read(agents).replace('Hermes 管本机技能与操作经验，','所有接入方共用本机 OpenViking 治理网关。')
check(!/Hermes/i.test(guidance),'Obsolete guidance')
updates.set(agents,guidance)
for(const s of skillNames)updates.set(s,read(local('SKILL.md')))
updates.set(hermes,null)
updates.set(path.join(old,'ov.mjs'),"// Compatibility entry point for existing integrations.\nimport '../gateway/ov.mjs'\n")
updates.set(toml,read(toml)+extra)
updates.set(hooks,hookDefinition)
const entries=[...updates].map(([p,b])=>({p,before:fileHash(p),after:b===null?null:digest(b)}))
console.log('Validated dedicated runtime, stdio MCP, user hook, DSH package and retirement scope')
if(cmd==='plan')process.exit(0)
fs.mkdirSync(backup,{recursive:true})
for(const [i,e] of entries.entries())if(e.before!==null&&e.p!==toml&&e.p!==patch)atomic(path.join(backup,'original-'+i),fs.readFileSync(e.p))
const done=[]
let started=false
try{
 for(const [i,e] of entries.entries()){
  check(fileHash(e.p)===e.before,'Concurrent edit')
  if(e.after===null){check(e.p===hermes,'Unexpected removal');fs.unlinkSync(e.p)}
  else atomic(e.p,updates.get(e.p))
  done.push(i)
  if(e.p===lock){started=true;installPackage();check(fileHash(path.join(mod,'shared/agent-hook-runtime.mjs'))===adapter,'Installed module mismatch')}
 }
 const m={entries,adapter}
 check(!diff(m).length,'Roundtrip failure')
 atomic(stamp,JSON.stringify(m,null,2))
 console.log('Installed and verified on disk')
}catch(e){
 for(const i of done.reverse()){
  const x=entries[i]
  if(fileHash(x.p)!==x.after)continue
  if(x.before===null)fs.unlinkSync(x.p)
  else atomic(x.p,x.p===toml?read(toml).slice(0,-extra.length):x.p===patch?read(patch).replace(off,toggle):fs.readFileSync(path.join(backup,'original-'+i)))
 }
 if(started)installPackage()
 throw e
}
