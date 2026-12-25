import test from 'node:test'
import assert from 'node:assert/strict'
import {before,route,processRequest,governEntries,prepareCapture} from './gateway.mjs'
import {normalize,recordId,cost} from './policy.mjs'
import {scope,analyze} from './dream.mjs'
import {proposals} from './candidates.mjs'
import {write} from './store.mjs'
import fs from 'node:fs'
const rule=normalize({scope,source:'user',agent:'test',kind:'decision',key:'one',value:'规则',effective:'2026-12-24T00:00:00Z'})
const fixture=(rows=[])=>{
 const files=new Map(rows.map(r=>[recordId(r)+'.md','OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n'+JSON.stringify(r)]))
 const calls=[]
 return {files,calls,list:async()=>[...files.keys()].map(name=>({name})),read:async uri=>files.get(uri.split('/').pop()),api:async(url,params,x)=>{
  calls.push(x)
  if(url.endsWith('/write'))files.set(x.uri.split('/').pop(),x.content)
  else return {resources:[],memories:[]}
 }}
}
test('declining memory stops reads before any backend call, capture opt-out drops a message',async()=>{
 let reads=0
 for(const prompt of ['OpenViking 不要查记忆','不要召回 OpenViking','不要使用记忆库，OpenViking 排查','do not search memory for OpenViking']){
  const b=await before({prompt},{list:async()=>{reads++;return []},api:async()=>{reads++}})
  assert.equal(b.context,'')
 }
 assert.equal(reads,0)
 assert.equal(prepareCapture({parts:[{type:'text',text:'这次不要归档。模拟内容'}]}),null)
 assert.ok(prepareCapture({parts:[{type:'text',text:'继续验证'}]}))
})
test('auto budget uses final representation and retains a relevant failure',async()=>{
 const rows=['one','two','three'].map(key=>normalize({...rule,key,value:'限'.repeat(71)}))
 rows.push(normalize({...rule,kind:'failure',source:'verified',key:'retry',value:'旧库异常',evidence:'已验证',retry:'升级复测'}))
 const r=await before({prompt:'OpenViking 审查'},fixture(rows))
 assert.match(r.context,/升级复测/)
 assert.equal(r.overflow.length,0)
 assert.ok(cost(r.context)<=850)
 assert.equal(route({prompt:'OpenViking 旧库超时'}).mode,'debug')
})
test('oversized handoff does not suppress optional lookup, no raw prompt sent',async()=>{
 const c=fixture([normalize({...rule,kind:'handoff',evidence:'限'.repeat(800),value:'界'.repeat(800),attempts:'a',next:'b'})])
 const r=await before({prompt:'OpenViking 继续复查旧库，私有字样xyz'},c)
 assert.ok(r.overflow.length)
 assert.ok(c.calls.some(x=>x.query.includes('旧库')))
 assert.ok(!JSON.stringify(c.calls).includes('私有字样'))
})
test('a plan cannot archive intervening same-key work, unrelated work does not invalidate it',async()=>{
 const a=normalize({...rule,kind:'handoff',source:'verified',value:'v1',evidence:'a',attempts:'b',next:'c'})
 const c=fixture([a])
 const record={...a,action:'archive',effective:'2026-12-24T03:00:00Z'}
 const p=await processRequest({name:'memory_plan',arguments:{record}},c)
 const request={name:'memory_commit',arguments:{record,confirmed:true,operation:p.op,planId:p.id}}
 await write(c,{...a,key:'other'},true)
 assert.equal((await processRequest({name:'memory_plan',arguments:{record}},c)).id,p.id)
 await write(c,{...a,value:'v2',effective:'2026-12-24T01:00:00Z'},true)
 await assert.rejects(processRequest(request,c))
 assert.equal(c.files.size,3)
})
test('native summaries do not reintroduce stale runs or mixed unmarked events',async()=>{
 const entries=['OpenViking 不再使用的配置','其他仓库正在训练 PID 123','OpenViking 旧版本'].map((text,i)=>({text,uri:'viking://user/demo/memories/events/'+i}))
 assert.equal((await governEntries(entries,{prompt:'OpenViking 排查',structured:false})).rendered,'')
})
test('SDK version parsing handles release aliases, dependencies and comparisons',async()=>{
 const c=fixture()
 c.read=async uri=>fs.readFileSync('../DrivingSDK-KB/DrivingSDK/'+uri.split('DrivingSDK/')[1],'utf8')
 for(const prompt of ['DrivingSDK 版本 26.2 的 knn_query','DrivingSDK release-26.2 knn_query']){
  const r=await before({prompt},c)
  assert.match(r.context,/未收录/)
  assert.doesNotMatch(r.context,/master/)
 }
 const mix=await before({prompt:'DrivingSDK v26.3.0 对应 PyTorch v2.7.1'},c)
 assert.doesNotMatch(mix.context,/未收录/)
 const compare=await before({prompt:'DrivingSDK master 和正式版对比 knn_query'},c)
 assert.match(compare.context,/v26\.3\.0/)
 assert.match(compare.context,/master/)
})
test('equivalent success conclusions tolerate terminal punctuation, preserve numerical differences',()=>{
 const a=normalize({...rule,kind:'success',source:'verified',value:'交接验证通过 2.1',evidence:'检查甲'})
 const b=normalize({...a,key:'two',value:a.value+'。',effective:'2026-12-24T03:00:00Z',evidence:'检查乙'})
 const drafts=rs=>proposals(analyze(rs,new Date('2026-12-25T00:00:00Z'))).filter(x=>x.draft).length
 assert.equal(drafts([a,b]),1)
 assert.equal(drafts([a,{...b,value:'交接验证通过 21'}]),0)
 assert.equal(drafts([a,{...b,key:a.key}]),0)
})
