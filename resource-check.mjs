import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {hash,cost} from './policy.mjs'
process.env.OV_METRICS_OFF='1'
const g=path.join(os.homedir(),'.openviking/gateway')
const {before}=await import(pathToFileURL(path.join(g,'gateway.mjs')))
const publicRoot='viking://resources/DrivingSDK'
const cwd=path.dirname(import.meta.dirname)
const prompts=[
 ['master knn_query 批次内点数不足怎么填充？','idx=-1','1e5'],
 ['DrivingSDK v26.3.0 knn_query 怎么用？','未命中'],
 ['bev_pool_v3 不传深度坐标顺序？','h, w, d, b'],
 ['Sparse4D 训练结束卡住没有输出 FPS','tee','EOF'],
 ['DrivingSDK 26.3.0 模型训练用哪个版本 PyTorch','2.7.1','26.2.0'],
 ['昇腾 BEVFormer 模型怎么训练','BEVFormer/README.md'],
 ['DrivingSDK Patcher 迁移','Migration.md'],
 ['DrivingSDK 架构图','Gallery.md'],
 ['DrivingSDK v26.2.0 安装','未收录'],
 ['帮忙翻译这段话'],['调试别的程序'],['secret=redacted DrivingSDK']
]
const times=[],budgets=[]
for(const [prompt,...keys] of prompts){
 const t=performance.now()
 const r=await before({prompt,cwd})
 times.push(Math.round(performance.now()-t))
 budgets.push(cost(r.context))
 for(const key of keys)assert.ok(r.context.includes(key),prompt+' '+r.context.slice(0,200))
 if(!keys.length)assert.equal(r.context,'')
 if(prompt.includes('v26.3.0'))assert.ok(!r.context.includes('master'))
 assert.ok(cost(r.context)<=850)
}
console.log({cases:prompts.length,positive:9,negative:3,timesMs:times,budgetUnits:budgets})
const invoke=(mode,obj)=>{
 const r=spawnSync(process.execPath,[path.join(g,'server.mjs'),mode],{input:JSON.stringify(obj)+'\n',encoding:'utf8',timeout:20000,maxBuffer:10*1024*1024})
 assert.equal(r.status,0,r.stderr)
 return JSON.parse(r.stdout)
}
const prompt=prompts[0][0]
if(process.argv.includes('--dsh')){
 const mod=f=>pathToFileURL(path.join(os.homedir(),'.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin',f))
 const {resolveConfig}=await import(mod('config.mjs'))
 const {makeAgentFetchJSON,recallDetailsForPrompt}=await import(mod('shared/agent-hook-runtime.mjs'))
 const cfg=resolveConfig()
 const {fetchJSON}=makeAgentFetchJSON(cfg,cwd)
 const dsh=await recallDetailsForPrompt(fetchJSON,cfg,prompt,cwd,(event,data)=>console.log(event,data?.status),{})
 console.log('DSH',dsh.stage,dsh.budgetUsed,dsh.block?.includes(publicRoot),dsh.block?.includes('idx=-1'))
 assert.ok(dsh.block.includes(publicRoot)&&dsh.block.includes('idx=-1'))
}

const hook=invoke('hook',{hook_event_name:'UserPromptSubmit',cwd,prompt})
assert.ok(hook.hookSpecificOutput.additionalContext.includes('idx=-1'))
const mcp=(name,args)=>{
 const {result}=invoke('mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'resource_'+name,arguments:{library:'DrivingSDK',...args}}})
 assert.ok(!result?.isError&&result?.content,name)
 return [JSON.parse(result.content[0].text),result.content[1]]
}
const file='master/docs/zh/api/context/knn_query[beta].md'
const [a]=mcp('search',{version:'master',query:'knn_query'})
assert.equal(a.hits[0].path,file)
const [b]=mcp('grep',{version:'master',path:'master/docs/zh/api/context',pattern:'mx_driving.knn_query('})
assert.equal(b.matches[0].path,file)
const [d]=mcp('read',{path:file,start:b.matches[0].line,limit:30})
assert.match(d.text,/idx=-1/)
const [l]=mcp('list',{path:'master/docs/zh/api/context',summaries:true})
assert.ok(l.entries.some(x=>x.path===file))
for(const img of ['master/docs/assets/driving-sdk-banner.png','master/docs/assets/showcase/bevformer-nuscenes.gif']){
 const [s,i]=mcp('image',{path:img})
 assert.equal(i.type,'image')
 assert.equal(hash(Buffer.from(i.data,'base64')),s.sha256)
}
console.log('Fresh hook, MCP five tools, digest-verified PNG/GIF passed')
