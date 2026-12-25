import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {normalize,recordId} from './policy.mjs'

test('CLI requires the exact preview and op, rejects stale, changed or missing input',t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'ov-cli-'))
 t.after(()=>{assert.equal(path.dirname(home),path.resolve(os.tmpdir()));fs.rmSync(home,{recursive:true})})
 const root=path.join(home,'.openviking'),gateway=path.join(root,'gateway')
 fs.mkdirSync(gateway,{recursive:true})
 fs.writeFileSync(path.join(root,'ovcli.conf'),JSON.stringify({url:'http://fixture.invalid',api_key:'fixture'}))
 for(const file of ['client.mjs','policy.mjs','store.mjs','ov.mjs'])fs.copyFileSync(path.join(import.meta.dirname,file),path.join(gateway,file))
 const record=normalize({scope:'demo/local/test/v1',kind:'handoff',key:'work',agent:'fixture',source:'verified',attempts:'test',value:'step',next:'verify',evidence:'pass',effective:'2026-01-01T00:00:00Z'})
 const updated=normalize({...record,value:'newer',effective:'2026-01-02T00:00:00Z'})
 const archive={...record,action:'archive',effective:'2026-01-03T00:00:00Z'}
 const stub=[
  'const files=JSON.parse(process.env.FIXTURE);',
  'globalThis.fetch=async (url,options)=>{',
  ' const file=url.searchParams.get("uri")?.split("/").pop();',
  ' if(url.pathname.endsWith("/ls"))return Response.json({result:Object.keys(files).map(name=>({name}))});',
  ' if(url.pathname.endsWith("/read"))return Response.json({result:files[file]});',
  ' if(url.pathname.endsWith("/write")){const x=JSON.parse(options.body);files[x.uri.split("/").pop()]=x.content;return Response.json({result:true})}',
  ' throw Error("unexpected endpoint")',
  '}'
 ].join('\n')
 const run=(rows,...args)=>{
  const fixture=Object.fromEntries(rows.map(x=>[recordId(x)+'.md','OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n'+JSON.stringify(x)]))
  return spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),path.join(gateway,'ov.mjs'),...args],{input:JSON.stringify(archive),encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home,FIXTURE:JSON.stringify(fixture)}})
 }
 const p=JSON.parse(run([record],'plan').stdout)
 assert.equal(p.op,'ARCHIVE')
 assert.notEqual(run([record],'commit').status,0)
 assert.notEqual(run([record],'commit',p.id).status,0)
 assert.notEqual(run([record],'commit',p.id,'ADD').status,0)
 assert.notEqual(run([record,updated],'commit',p.id,p.op).status,0)
 const ok=run([record],'commit',p.id,p.op)
 assert.equal(ok.status,0,ok.stderr)
 assert.equal(JSON.parse(ok.stdout).id,p.recordId)
 assert.ok(JSON.parse(ok.stdout).verified)
 assert.ok(!fs.readdirSync(gateway).some(n=>n.startsWith('.commit-')))
})
