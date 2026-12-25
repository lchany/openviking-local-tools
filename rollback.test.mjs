import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
test('isolated install, verify, drift protection and byte-exact rollback',t=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'ov-fixture-'))
 const file=x=>path.join(d,x)
 const write=(x,s)=>{fs.mkdirSync(path.dirname(file(x)),{recursive:true});fs.writeFileSync(file(x),s)}
 const read=x=>fs.readFileSync(file(x),'utf8')
 const src=x=>fs.readFileSync(path.join(import.meta.dirname,x),'utf8')
 for(const f of ['policy.mjs','store.mjs','client.mjs','ov.mjs','SKILL.md','filters.mjs'])write(f,src(f))
 const initial={'.codex/AGENTS.md':'original codex\r\n','.dsh/AGENTS.md':'仅对新增或变化的已确认事实及时用 OpenViking 的 remember 保存\r\n','.openviking/ovcli.conf':'{"plugin":{"recallMaxTokens":850}}'}
 for(const [p,s] of Object.entries(initial))write(p,s)
 const fixture=src('install.mjs').replace('const root=os.homedir()','const root=hereForTest()').replace("'D:/example-hermes/skills'","path.join(root,'mockHermes/skills')").replace("const base=path.join(dsh,","const base=path.join(os.homedir(),'.dsh',")
 assert.ok(!fixture.includes('D:/example-hermes/')&&fixture.includes('root=hereForTest()'))
 write('install.mjs','function hereForTest(){return import.meta.dirname}\n'+fixture)
 const run=cmd=>spawnSync(process.execPath,[file('install.mjs'),cmd],{encoding:'utf8'})
 // Production filters are already loaded by resolveConfig; this test targets file operations.
 const r=run('install')
 assert.equal(r.status,0,r.stderr)
 assert.equal(run('verify').status,0)
 const old=read('.dsh/AGENTS.md')
 write('.dsh/AGENTS.md',old+'fixture change')
 assert.notEqual(run('rollback').status,0)
 assert.equal(read('.dsh/AGENTS.md'),old+'fixture change')
 write('.dsh/AGENTS.md',old)
 assert.equal(run('rollback').status,0)
 for(const [p,s] of Object.entries(initial))assert.equal(read(p),s)
 assert.equal(fs.existsSync(file('.openviking/project-policy/ov.mjs')),false)
 assert.equal(path.dirname(path.resolve(d)),path.resolve(os.tmpdir()))
 assert.ok(path.basename(d).startsWith('ov-fixture-'))
 fs.rmSync(d,{recursive:true})
})
