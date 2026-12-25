import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {hash} from './policy.mjs'

test('verify scoped config additions, reject drift, refresh and roll back only gateway files',t=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'ov-core-'))
 t.after(()=>fs.rmSync(d,{recursive:true}))
 const file=p=>path.join(d,p)
 const put=(p,s)=>{fs.mkdirSync(path.dirname(file(p)),{recursive:true});fs.writeFileSync(file(p),s)}
 const get=p=>fs.readFileSync(file(p),'utf8')
 const src=f=>fs.readFileSync(path.join(import.meta.dirname,f),'utf8')
 put('gateway-install.mjs',src('gateway-install.mjs').replace('root=os.homedir()','root=import.meta.dirname').replace("'D:/example-hermes/skills/ov-project-memory/SKILL.md'","path.join(root,'unused')"))
 const run=cmd=>spawnSync(process.execPath,[file('gateway-install.mjs'),cmd],{encoding:'utf8'})
 const entries=[]
 const track=(p,s)=>{put(p,s);entries.push({p:file(p),after:hash(s)})}
 for(const name of ['client.mjs','policy.mjs','store.mjs','gateway.mjs','ov.mjs','server.mjs','bindings.json','SKILL.md']){
  put(name,src(name))
  track('.openviking/gateway/'+name,'prior '+name)
 }
 for(const skill of ['.openviking/project-policy','.codex/skills/ov-project-memory','.dsh/skills/ov-project-memory'])track(skill+'/SKILL.md','prior skill')
 for(const name of ['resources.json','resources.mjs','ascend.json','ascend.mjs'])put(name,src(name))
 const cfg='.codex/config.toml',patch='.dsh/profiles/desktop/cordis.patch.yml',agents='.dsh/AGENTS.md',core='.openviking/gateway/store.mjs'
 track(cfg,'[mcp_servers.ov_gateway]\ncommand = "node"\n')
 track(patch,'- id: hermes-evolve\n  disabled: true\n')
 track(agents,'instructions\n')
 put('.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin/shared/agent-hook-runtime.mjs','adapter')
 put('.openviking/gateway-backup-v1/installed.json',JSON.stringify({entries,adapter:hash('adapter')}))
 const trust="[hooks.state.'"+file('.codex/hooks.json')+":user_prompt_submit:0:0']\ntrusted_hash = \"sha256:"+'a'.repeat(64)+'"\n\n'
 const extended=trust+get(cfg)+'\n\n[mcp_servers.codegraph]\ncommand = "local"\n'
 put(cfg,extended)
 put(agents,get(agents)+'\n\n## 本机代码导航\nnotes')
 put(patch,get(patch)+'\n\n- insert:\n    - id: mcp-server-codegraph\n')
 assert.equal(run('verify').status,0)
 put(cfg,extended.replace('"node"','"other"'))
 assert.notEqual(run('verify').status,0)
 assert.notEqual(run('refresh-core').status,0)
 put(cfg,extended)
 const update=run('refresh-core')
 assert.equal(update.status,0,update.stderr)
 assert.equal(get(core),src('store.mjs'))
 assert.equal(get('.openviking/gateway/resources.mjs'),src('resources.mjs'))
 assert.equal(run('verify').status,0)
 put('ov.mjs',src('ov.mjs')+'\n// separate update')
 assert.equal(run('refresh-core').status,0)
 assert.equal(run('rollback-core').status,0)
 assert.equal(get('.openviking/gateway/ov.mjs'),src('ov.mjs'))
 put(core,'independent edit')
 assert.notEqual(run('rollback-core').status,0)
 assert.equal(get(core),'independent edit')
 put(core,src('store.mjs'))
 assert.equal(run('rollback-core').status,0)
 assert.equal(get(core),'prior store.mjs')
 assert.ok(!fs.existsSync(file('.openviking/gateway/resources.mjs')))
 assert.equal(get(cfg),extended)
 assert.equal(run('verify').status,0)
})
