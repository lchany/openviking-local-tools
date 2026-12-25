import {pathToFileURL} from 'node:url'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
process.env.OV_METRICS_OFF='1'
const root=os.homedir()
const join=f=>path.join(root,'.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin',f)
const {resolveConfig,PLUGIN_VERSION}=await import(pathToFileURL(join('config.mjs')))
const {makeAgentFetchJSON,recallDetailsForPrompt}=await import(pathToFileURL(join('shared/agent-hook-runtime.mjs')))
const gateway=path.join(root,'.openviking/gateway')
const {sameConnection}=await import(pathToFileURL(path.join(gateway,'gateway.mjs')))
const key=process.env.OV_CHECK_KEY||'example-decision'
const cfg=resolveConfig()
assert.ok(PLUGIN_VERSION.includes('gateway'))
const {fetchJSON}=makeAgentFetchJSON(cfg)
const prompt='继续 OpenViking 记忆治理'
const response=await recallDetailsForPrompt(fetchJSON,cfg,prompt,process.cwd(),()=>{},{})
console.log({version:PLUGIN_VERSION,sameConnection:sameConnection(cfg),stage:response.stage,budget:response.budgetUsed,structured:response.block.includes(key)})
assert.equal(response.stage,'governed')
assert.ok(response.block.includes(key))
const empty=await recallDetailsForPrompt(fetchJSON,{...cfg,autoRecall:false},prompt,process.cwd(),()=>{},{})
assert.equal(empty.block,'')
const app=path.join(gateway,'server.mjs')
const run=(mode,input)=>{const r=spawnSync(process.execPath,[app,mode],{encoding:'utf8',timeout:16000,input:JSON.stringify(input)+'\n'});assert.equal(r.status,0);return JSON.parse(r.stdout)}
const context=run('hook',{hook_event_name:'UserPromptSubmit',prompt,cwd:process.cwd()})
assert.ok(context.hookSpecificOutput.additionalContext.includes(key))
const args={name:'memory_recall',arguments:{scope:'openviking/shared/local/v1',mode:'resume'}}
const normal=run('json',args)
const mcp=JSON.parse(run('mcp',{id:1,jsonrpc:'2.0',method:'tools/call',params:args}).result.content[0].text)
assert.deepEqual(normal.items,mcp.items)
assert.ok(mcp.items.some(r=>r.key===key))
const part={name:'memory_recall',arguments:{scope:args.arguments.scope,key:key,part:'decision.value'}}
const detail=JSON.parse(run('mcp',{id:2,jsonrpc:'2.0',method:'tools/call',params:part}).result.content[0].text)
const current=normal.items.find(r=>r.key===key)
assert.equal(detail.items[0].id,current.id)
assert.equal(detail.items[0].value,current.value)
assert.equal(run('json',part).items[0].id,current.id)
const bound=run('hook',{hook_event_name:'UserPromptSubmit',prompt:'继续',cwd:import.meta.dirname})
assert.ok(bound.hookSpecificOutput.additionalContext.includes(key))
assert.deepEqual(run('hook',{hook_event_name:'UserPromptSubmit',prompt:'继续',cwd:path.dirname(import.meta.dirname)}),{})
console.log('Verified exact workspace boundary and active field reads')
console.log('Native recall adapter, off-switch, hook payload, MCP and JSON checked using current user scope')
