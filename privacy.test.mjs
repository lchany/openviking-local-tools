import test from 'node:test'
import assert from 'node:assert/strict'
import {captureEvent,redactText,prepareCapture,before,processRequest,noCapture,noRecall} from './gateway.mjs'
import {cost} from './policy.mjs'
import {fitResources} from './resources.mjs'
import fs from 'node:fs'

test('DSH opt-out covers assistant and user-role tools until a genuine new input',()=>{
 let state={}
 function next(type,content,kind='user'){
  const m={role:type==='assistant/message'?'assistant':'user',parts:[{type:'text',text:content}]}
  const {muted,messages}=captureEvent(state,{type},[{payload:{source:{kind}},content}],[m])
  state={ovCaptureMuted:muted}
  return messages[0]
 }
 assert.ok(next('user/message','请分析'))
 assert.ok(next('assistant/message','已核对'))
 assert.ok(next('tool/result','普通结果','tool'))
 assert.equal(next('user/message','仅供本轮检查，不要归档'),null)
 assert.equal(next('tool/call',''),null)
 assert.equal(next('tool/result','内部输出','tool'),null)
 assert.equal(next('assistant/message','内部回答'),null)
 assert.ok(next('user/message','下一轮正常采集'))
 assert.ok(next('assistant/message','下一轮回答'))
 assert.equal(noCapture('不要修改代码'),false)
 assert.equal(noRecall('继续使用 OpenViking'),false)
})
test('normal capture survives with redacted contact and path fields',()=>{
 const s='验证 test@example.invalid C:\\demo\\mock.txt 192.0.2.99'
 assert.equal(redactText(s),'验证 [REDACTED] [REDACTED] [REDACTED]')
 const p=prepareCapture({parts:[{type:'tool',tool_output:s}]})
 assert.equal(p.parts[0].tool_output,redactText(s))
 assert.doesNotMatch(redactText('password="not a real password"'),/real password/)
})
test('only approved Ascend files are retrievable, no caller text or foreign identity is accepted',async()=>{
 const catalogs=JSON.parse(fs.readFileSync(new URL('./ascend.json',import.meta.url)))
 const library='huawei-ascend'
 const path=Object.keys(catalogs[library].files).find(n=>n.includes('hccl-intro')&&n.endsWith('.md'))
 const root='viking://user/test/resources/docs/public/huawei-ascend'
 let payload
 const fake={cfg:{},api:async(url,_,x)=>{
  if(url.endsWith('/ls'))return [{isDir:true,uri:root,name:library}]
  payload=x
  return {resources:[{uri:root.replace('/test/','/other/')+'/'+path},{uri:root+'/private.md'}]}
 },read:async()=>'changed file'}
 const r=await before({prompt:'私有项目abc HCCL 集合通信'},fake)
 assert.equal(r.context,'')
 assert.ok(payload.query.includes('HCCL'))
 assert.doesNotMatch(payload.query,/私有项目|abc/)
 const read=path=>processRequest({name:'resource_read',arguments:{library,path}},fake)
 await assert.rejects(read(path))
 for(const p of ['../test','master/other.md','/absolute','x%2f..','cann/./bad'])await assert.rejects(read(p))
 fake.cfg.recallExcludeUris=[root+'/cann']
 await assert.rejects(processRequest({name:'resource_list',arguments:{library,path:'cann'}},fake))
 await assert.rejects(processRequest({name:'reference_skill'},fake))
})
test('retains a fitting path instead of discarding all documents when combined',()=>{
 const mem={context:'规则'.repeat(60)}
 const docs={context:'证据\n'+JSON.stringify({path:'a.md',excerpt:'限'.repeat(210)})}
 const out=fitResources(mem,docs,250)
 assert.ok(out.context.startsWith(mem.context))
 assert.match(out.context,/a.md/)
 assert.doesNotMatch(out.context,/excerpt/)
 assert.ok(cost(out.context)<=250)
})
test('unavailable Ascend versions never substitute a different snapshot',async()=>{
 let calls=0
 const r=await before({prompt:'CANN 8.1.0 环境变量'},{api:async()=>{calls++}})
 assert.equal(calls,0)
 assert.match(r.context,/未收录指定组件版本/)
 assert.doesNotMatch(r.context,/9\.2\.0/)
})
