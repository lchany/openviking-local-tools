// Native event adapter with a memory-only transport and isolated hook cursor.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
process.env.OV_METRICS_OFF='1'
const root=path.join(os.homedir(),'.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin')
const mod=f=>import(pathToFileURL(path.join(root,f)))
const {resolveConfig}=await mod('config.mjs')
const {capture}=await mod('shared/flow/capture.mjs')
const {decode}=await mod('decode.mjs')
const {recallDetailsForPrompt}=await mod('shared/agent-hook-runtime.mjs')
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ov-dsh-test-'))
const cfg={...resolveConfig(),hookStateDir:folder,pendingDir:folder}
assert.ok(cfg.autoCapture&&cfg.captureAssistantTurns&&cfg.captureToolResults)
const sent=[]
const emit=async (type,content,role,kind)=>{
 const message={role,source:{kind},content:[{type:'text',text:content}]}
 const event={type,data:type==='user/message'?message:{message}}
 await capture({host:{id:'dsh',facts:{transcript:false},decode},inProcess:true,stage:'turnEnd',stateKey:'fixture',cfg,read:{},payload:{event},sessionId:'fixture',log:()=>{},outcome:{},
  fetchJSON:async(url,init)=>{sent.push(init.body);return {ok:true,status:200,result:{}}}})
}
try{
 await emit('user/message','普通消息 A1','user','user')
 await emit('assistant/message','助手回复 A2','assistant','assistant')
 await emit('tool/result','工具结果 A3','user','tool')
 await emit('user/message','本轮不要归档 B1','user','user')
 await emit('assistant/message','不应外发 B2','assistant','assistant')
 await emit('tool/result','工具 B3','user','tool')
 await emit('user/message','下一轮 C1 demo@example.invalid','user','user')
 await emit('assistant/message','正常 C2','assistant','assistant')
 for(const token of ['A1','A2','A3','C1','C2'])assert.ok(sent.some(t=>t.includes(token)),token)
 assert.doesNotMatch(sent.join(''),/B1|B2|B3|demo@example/)
 console.log('Automatic capture, turn suppression, next-turn recovery and redaction OK')
}finally{
 assert.equal(path.dirname(folder),path.resolve(os.tmpdir()))
 fs.rmSync(folder,{recursive:true})
}
let calls=0
const request=async(status,prompt,opts={})=>recallDetailsForPrompt(async()=>{calls++;return {ok:false,status}},cfg,prompt,process.cwd(),()=>{},{peer:{peerId:''},...opts})
const muted=await request(503,'不要查记忆 OpenViking')
assert.equal(muted.block,'')
assert.equal(calls,0)
const fallback=await request(503,'继续 OpenViking 记忆审核')
assert.equal(fallback.stage,'fallback')
assert.ok(fallback.block.includes('ACTIVE'))
assert.equal((await request(403,'继续 OpenViking 记忆审核')).block,'')
assert.equal((await request(503,'继续 OpenViking 记忆审核',{strictPeerScope:true})).block,'')
console.log('Native opt-out, service fallback, permission and strict scope checks OK')
