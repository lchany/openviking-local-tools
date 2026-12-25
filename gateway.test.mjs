import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {route,before,prepareCapture,processRequest,governEntries} from './gateway.mjs'
import {normalize} from './policy.mjs'
import path from 'node:path'
const scope='demo/repo/test/v1'
const record={scope,key:'safety',kind:'constraint',agent:'external-agent.17',source:'user',effective:'2026-10-01T10:00:00Z',value:'仅审查'}
const fake=()=>{const files=new Map()
return {files,cfg:{},list:async d=>[...files.keys()].map(p=>({name:p.split('/').pop()})),read:async uri=>files.get(uri),api:async (route,params,x)=>{assert.equal(route,'/api/v1/content/write');files.set(x.uri,x.content)}}}
test('stable arbitrary identities supported',()=>{
 for(const name of ['外部助手','code-tools.1','terminal+v3'])assert.equal(normalize({...record,agent:name}).agent,name)
 for(const name of ['','../escape','a/b','agent\nshell'])assert.throws(()=>normalize({...record,agent:name}))
})
test('two unrelated callers can exchange a verified record via one backend',async()=>{
 const c=fake()
 const preview=await processRequest({name:'memory_plan',arguments:{record}},c)
 assert.equal(c.files.size,0)
 const args={record,planId:preview.id,operation:preview.op,confirmed:true}
 await assert.rejects(processRequest({name:'memory_commit',arguments:{...args,confirmed:false}},c))
 await assert.rejects(processRequest({name:'memory_commit',arguments:{...args,record:{...record,value:'其他'}}},c))
 assert.equal(c.files.size,0)
 assert.ok((await processRequest({name:'memory_commit',arguments:args},c)).verified)
 const res=await processRequest({name:'memory_recall',arguments:{scope}},c)
 assert.equal(res.items[0].agent,record.agent)
 assert.equal((await processRequest({name:'memory_plan',arguments:{record:{...record,agent:'next-client'}}},c)).op,'SKIP')
})
test('unscoped or sensitive prompts make no backend call',async()=>{
 for(const prompt of ['翻译这段话','收到','ExampleA 和 ExampleB','api_key=synthetic ExampleA','普通问题'])assert.equal((await before({prompt},{})).context,'')
})
test('explicit scopes and workspace binding do not depend on app',()=>{
 const cwd=process.cwd()
 assert.equal(route({prompt:'continue',scope}).scope,scope)
 assert.equal(route({cwd,prompt:'继续'},{workspaces:{[cwd]:scope},topics:{}}).scope,scope)
 assert.equal(route({cwd:cwd+'wrong',prompt:'继续'},{workspaces:{[cwd]:scope},topics:{}}),null)
})
test('capture: do not store secrets, preserve authorization signal',()=>{
 assert.equal(prepareCapture({parts:[{type:'text',text:'api_key=synthetic'}]}),null)
 assert.equal(prepareCapture({parts:[{type:'text',text:'谢谢'}]}),null)
 assert.equal(prepareCapture({parts:[{type:'text',text:'同意'}]}).parts[0].text,'同意')
})
test('native response governed independently of client',async()=>{
 const entries=['ExampleA 已废弃','ExampleB 历史','ExampleA 当前信息','ExampleA 当前信息','api_key=synthetic'].map((text,i)=>({uri:'viking://user/u/memories/events/e'+i,text}))
 const r=await governEntries(entries,{prompt:'ExampleA 操作',structured:false})
 assert.equal(r.entries.length,1)
 assert.ok(r.rendered.includes('当前信息'));assert.ok(!r.rendered.includes('synthetic'))
})
test('MCP negotiates stdio and advertises generic operations',()=>{
 const input=[{method:'initialize',params:{protocolVersion:'2025-06-18'}},{method:'tools/list'},{method:'ping'},{method:'tools/call',params:{name:'memory_before',arguments:{prompt:'谢谢'}}}].map((x,id)=>JSON.stringify({...x,id,jsonrpc:'2.0'})).join('\n')
 const out=spawnSync(process.execPath,[path.join(import.meta.dirname,'server.mjs'),'mcp'],{input,encoding:'utf8'})
 const results=out.stdout.trim().split('\n').map(x=>JSON.parse(x).result)
 assert.equal(results[0].protocolVersion,'2025-06-18')
 assert.equal(results[1].tools.length,10)
 assert.ok(results[1].tools.find(t=>t.name==='reference_skill').annotations.readOnlyHint)
 assert.equal(results[1].tools.filter(t=>t.name.startsWith('resource_')&&t.annotations.readOnlyHint).length,5)
 assert.equal(JSON.parse(results[3].content[0].text).context,'')
})
