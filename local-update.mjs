// Deploy companion changes after refreshing the shared gateway. Do not run a package manager.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {hash} from './policy.mjs'
import {upgrade} from './adapter-v2.mjs'
const home=os.homedir(),ov=path.join(home,'.openviking'),back=path.join(ov,'gateway-backup-v1')
const stamp=path.join(back,'installed.json'),local=path.join(back,'review-companions-v2')
const action=process.argv[2]
const check=(v,m)=>{if(!v)throw Error(m)}
check(['plan','apply','restore','verify'].includes(action),'Use plan, apply, verify or restore')
const previous={
 'shared/agent-hook-runtime.mjs':'6a13d3cb650ca846567e080abb20e1197daa2c2390cbd0f0c01f47071269ae50',
 'shared/flow/capture.mjs':'b6cd78b5bf0c0c8b346ab96671a2192c99ac99ec1ea71c4fc693f355cca62f0b',
 'shared/flow/prompt.mjs':'dd21ef6e9e29dfab449f0cfe12dc9f4f1f8b90980fcbf3cb78d4f9dca8763e16',
 'dream.mjs':'107a75fb623cdaef86aa52bd80ca6b1aa02cd5a8748489b946a561feab28d412',
 'candidates.mjs':'324cf43cc1a2b7d1ae4ec3eb8c11546e91355bd02afdc6a8427727f1d97119c4',
 'metrics.mjs':'4b5f01a08af96f53bc63288b9116c4e8cb94ca14c91d733a4b2bb7063bf8b5b2'
}
const read=p=>fs.readFileSync(p,'utf8')
const atomic=(p,data)=>{
 const tmp=p+'.stage-'+process.pid
 fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600})
 try{fs.renameSync(tmp,p)}catch(e){fs.unlinkSync(tmp);throw e}
}
const manifest=read(stamp),m=JSON.parse(manifest)
const restoring=action==='restore',installed=restoring||action==='verify'
const files=[]
for(const [name,expected] of Object.entries(previous)){
 const targets=name.startsWith('shared/')?['plugins/ov-gateway-adapter','profiles/desktop/node_modules/@openviking/dsh-memory-plugin'].map(p=>path.join(home,'.dsh',p,name)):[path.join(ov,'dream',name)]
 const snapshot=path.join(local,path.basename(name))
 const original=fs.existsSync(snapshot)?read(snapshot):read(targets[0])
 check(hash(original)===expected,'Previous version changed: '+name)
 const current=name.startsWith('shared/')?upgrade(name,original):read(path.join(import.meta.dirname,name))
 check(spawnSync(process.execPath,['--input-type=module','--check'],{input:current}).status===0,'Syntax: '+name)
 if(name==='shared/agent-hook-runtime.mjs'){
  check(m.adapter===(installed?hash(current):expected),'Adapter baseline changed')
  m.adapter=restoring?expected:hash(current)
 }
 for(const p of targets){
  const before=read(p)
  check(before===(installed?current:original),'Independent change: '+p)
  files.push({p,snapshot,original,before,after:restoring?original:current})
 }
}
if(action==='plan'||action==='verify'){console.log('Companion '+action+' OK',files.length);process.exit(0)}
if(!restoring){
 check(read(path.join(ov,'gateway/gateway.mjs'))===read(path.join(import.meta.dirname,'gateway.mjs')),'Refresh gateway first')
 fs.mkdirSync(local,{recursive:true})
 for(const x of files)if(!fs.existsSync(x.snapshot))fs.writeFileSync(x.snapshot,x.original,{flag:'wx'})
}
files.push({p:stamp,before:manifest,after:JSON.stringify(m,null,2)})
const changed=[]
try{
 for(const x of files){
  check(read(x.p)===x.before,'Concurrent edit')
  atomic(x.p,x.after)
  changed.push(x)
 }
 for(const x of files)check(read(x.p)===x.after,'Verification failed')
}catch(e){
 for(const x of changed.reverse())if(read(x.p)===x.after)atomic(x.p,x.before)
 throw e
}
console.log('Companion '+action+' OK')
