import test from 'node:test'
import assert from 'node:assert/strict'
import {before,processRequest} from './gateway.mjs'
import {cost} from './policy.mjs'
import fs from 'node:fs'
const root='viking://resources/DrivingSDK'
const api='master/docs/zh/api/context/knn_query[beta].md'
const readFile=p=>fs.readFileSync(new URL('../DrivingSDK-KB/DrivingSDK/'+p,import.meta.url))
function fake(){
 const calls=[]
 return {calls,cfg:{},list:async()=>[],api:async(route,params,x)=>{
  calls.push({route,params,x})
  if(route.endsWith('/find'))return {resources:['master/docs/zh/api/context/knn.md',api,'v26.3.0/docs/zh/api/context/knn.md'].map(p=>({uri:root+'/'+p})).concat({uri:root+'-other/test.md'})}
  if(route.endsWith('/grep'))return {matches:[{uri:root+'/'+api,line:6,content:'mx_driving.knn_query('}]}
  if(route.endsWith('/ls'))return [{uri:root+'/'+api,name:'knn_query[beta].md',isDir:false},{uri:root+'/bad',name:'bad'}]
  throw Error('unexpected call')
 },read:async uri=>readFile(uri.slice(root.length+1)).toString(),download:async uri=>readFile(uri.slice(root.length+1))}
}
const run=(name,args,c=fake())=>processRequest({name:'resource_'+name,arguments:{library:'DrivingSDK',...args}},c)
test('resource only automatic recall ranks API ahead of near neighbors, sends no raw prompt',async()=>{
 const c=fake()
 const r=await before({prompt:'我的私有客户ABC，master knn_query 点数不足怎么填充？'},c)
 assert.match(r.context,/idx=-1/)
 assert.match(r.context,/knn_query\[beta\]/)
 assert.ok(!JSON.stringify(c.calls).includes('私有客户'))
 assert.ok(!r.context.includes('v26.3.0'))
 assert.ok(cost(r.context)<=850)
})
test('no routing for private, trivial, sensitive or unrelated messages',async()=>{
 const c=fake()
 for(const prompt of ['谢谢','如何安装 Python','翻译 DrivingSDK','DrivingSDK token=abcdef','普通问题','帮我写个排序函数','NMS data','给我解释一下 knn','不要查资料库，DrivingSDK 怎么用']){
  assert.equal((await before({prompt},c)).context,'',prompt)
 }
 assert.equal(c.calls.length,0)
})
test('explicit unsupported release never falls through to master',async()=>{
 const c=fake()
 const r=await before({prompt:'DrivingSDK v26.2.0 knn_query 怎么用'},c)
 assert.doesNotMatch(r.context,/master|idx=-1/)
 assert.equal(c.calls.length,0)
 await assert.rejects(run('search',{version:'v26.2.0',query:'knn_query'},c))
})
test('release cannot inherit development-only API even if backend returns it',async()=>{
 const c=fake()
 const r=await before({prompt:'DrivingSDK v26.3.0 knn_query 点数不足'},c)
 assert.doesNotMatch(r.context,/master|idx=-1/)
 assert.match(r.context,/未命中|未收录/)
})
test('all resource endpoints enforce library and version boundary',async()=>{
 for(const p of ['../test','//server/share','viking://~/memories','master/../../test','master/%2e%2e','master\\docs','master/unknown','master/.overview.md',api+'\0']){
  for(const name of ['read','list','image','grep'])await assert.rejects(run(name,{path:p,pattern:'mx_driving'}))
 }
 await assert.rejects(run('read',{path:api,version:'v26.3.0'}))
 await assert.rejects(run('read',{path:api,library:'Other'}))
 await assert.rejects(run('search',{query:'api_key=example'}))
 await assert.rejects(run('grep',{pattern:'token=example'}))
 const {hits}=await run('search',{query:'knn_query',version:'master'})
 assert.equal(hits[0].path,api)
 assert.ok(hits.every(h=>h.path.startsWith('master/')))
 const c=fake()
 await run('grep',{pattern:'mx_driving.knn_query(',version:'master'},c)
 assert.equal(c.calls[0].x.pattern,'mx_driving\\.knn_query\\(')
})
test('read lines, image validation, stale and excluded files',async()=>{
 const r=await run('read',{path:api,start:6,limit:1})
 assert.match(r.text,/mx_driving.knn_query/)
 assert.equal(r.text.split('\n').length,1)
 const img=await run('image',{path:'master/docs/assets/driving-sdk-banner.png'})
 assert.equal(img.mimeType,'image/png')
 assert.ok(img.data.length>10000)
 await assert.rejects(run('image',{path:api}))
 const c=fake()
 c.read=async()=>'<fake>external content</fake>'
 await assert.rejects(run('read',{path:api},c))
 c.cfg.recallExcludeUris=[root+'/master']
 await assert.rejects(run('read',{path:api},c))
})
test('resource failure cannot remove a structured constraint',async()=>{
 const c=fake()
 const item={scope:'demo/repo/test/v1',kind:'constraint',key:'only',agent:'test',source:'user',effective:'2026-12-24T00:00:00.000Z',action:'set',value:'现有约束'}
 const {normalize,recordId}=await import('./policy.mjs')
 const record=normalize(item)
 c.list=async()=>[{name:recordId(record)+'.md'}]
 c.read=async uri=>uri.startsWith(root)?Promise.reject(Error('offline')):'OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n'+JSON.stringify(record)
 c.api=async(_r,_p,x)=>x.target_uri?.includes('memories')?{memories:[]}:new Promise(()=>{})
 const r=await before({prompt:'DrivingSDK 使用介绍',scope:item.scope},c)
 assert.match(r.context,/现有约束/)
 assert.equal(r.resourceStatus,'unavailable')
})
