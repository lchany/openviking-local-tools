import test from 'node:test'
import assert from 'node:assert/strict'
import {normalize,recordId,select,cost} from './policy.mjs'
import {recall,write} from './store.mjs'
import {before,route,processRequest} from './gateway.mjs'

const scope='demo/repo/local/v1'
const rule=normalize({scope,key:'boundary',kind:'constraint',agent:'test',source:'user',effective:'2026-10-01T00:00:00Z',value:'仅审查'})
const handoff=normalize({...rule,key:'stage',kind:'handoff',source:'verified',value:'已验证',attempts:'已测试',next:'检查分支',evidence:'测试通过'})
const failure=normalize({...rule,key:'build',kind:'failure',source:'verified',value:'启动失败',evidence:'日志',retry:'核实版本'})
function fixture(rows,search=async()=>({memories:[]})){
 const files=new Map(rows.map(r=>[recordId(r)+'.md','OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n\n'+JSON.stringify(r)]))
 return {files,list:async()=>[...files.keys()].map(name=>({name})),read:async p=>files.get(p.split('/').pop()),api:search}
}
test('optional search failure preserves constraints without leaking errors',async()=>{
 const c=fixture([rule],async()=>{throw Error('private-test')})
 const r=await before({scope,prompt:'继续'},c)
 assert.match(r.context,/仅审查/)
 assert.doesNotMatch(r.context,/private-test/)
 assert.ok(r.warnings>0)
 c.read=async()=>{throw Error('structured unavailable')}
 await assert.rejects(before({scope,prompt:'继续'},c),/structured unavailable/)
})
test('legacy time limit also applies to the relaxed search',async()=>{
 let n=0,signal
 const c=fixture([rule],async(a,b,d,s)=>{
  if(++n===1)return {memories:[]}
  signal=s
  return new Promise(resolve=>setTimeout(()=>resolve({memories:[]}),150))
 })
 const r=await recall(c,{scope,query:'demo',legacy:true,legacyDeadline:Date.now()+50})
 assert.equal(r.items[0].key,rule.key)
 assert.equal(r.legacyStatus,'timeout')
 assert.ok(signal.aborted)
})
test('optional warnings cannot evict a fitting rule and final packing reports overflow',async()=>{
 const c=fixture([normalize({...rule,value:'规'.repeat(458)})],async()=>{throw Error('test')})
 const res=await before({scope,prompt:'执行'},c)
 assert.ok(res.context.includes('规'.repeat(458)))
 assert.ok(res.warnings>0)
 for(let n=460;n<=480;n++){
  const r=await before({scope,prompt:'执行'},fixture([normalize({...rule,value:'规'.repeat(n)})]))
  assert.ok(cost(r.context)<=850)
  if(!r.context.includes('规'.repeat(n))){
   assert.match(r.context,/boundary/)
   assert.deepEqual(r.overflow,['boundary'])
  }
 }
})
test('checkpoint lifecycle resumes the latest verified stage then closes it',async()=>{
 const c=fixture([])
 c.api=async(url,p,x)=>{
  if(url==='/api/v1/search/find')return {memories:[]}
  c.files.set(x.uri.split('/').pop(),x.content)
 }
 const save=async record=>{
  const plan=await processRequest({name:'memory_plan',arguments:{record}},c)
  const result=await processRequest({name:'memory_commit',arguments:{record,confirmed:true,planId:plan.id,operation:plan.op}},c)
  assert.ok(result.verified)
 }
 await save(handoff)
 const latest={...handoff,agent:'dsh',next:'验证集成结果',effective:'2026-11-02T00:00:00Z'}
 await save(latest)
 const active=await before({scope,prompt:'继续'},c)
 assert.match(active.context,/验证集成结果/)
 assert.doesNotMatch(active.context,/检查分支/)
 await save({...latest,action:'archive',effective:'2026-11-03T00:00:00Z'})
 assert.equal((await before({scope,prompt:'继续'},c)).context,'')
 assert.equal(c.files.size,3)
})
test('oversize handoff and failure keep a reference and support bounded active field reads',async()=>{
 const s='例'.repeat(800)
 for(const [item,mode,field] of [[handoff,'resume','next'],[failure,'debug','retry']]){
  const long=normalize({...item,value:s,evidence:s,[field]:s,...(item===handoff?{attempts:s}:{})})
  const c=fixture([rule,long])
  const r=await recall(c,{scope,mode})
  assert.deepEqual(r.overflow,[item.key])
  assert.ok((await before({scope,mode,prompt:'继续'},c)).context.includes(item.key))
  const req={name:'memory_recall',arguments:{scope,key:item.key,part:item.kind+'.'+field}}
  const detail=await processRequest(req,c)
  assert.equal(detail.items[0][field],s)
  assert.equal(detail.items[0].evidence,undefined)
  assert.ok(cost(detail.items[0])<=detail.budget)
  assert.equal(detail.items[0].id,recordId(long))
  await assert.rejects(recall(c,{scope,part:req.arguments.part}))
  await assert.rejects(recall(c,{scope,key:item.key,part:'handoff.constructor'}))
  for(const action of ['archive','revoke']){
   const end=normalize({...item,source:'user',action,effective:'2026-11-15T00:00:00Z'})
   assert.deepEqual((await processRequest(req,fixture([long,end]))).items,[])
  }
 }
})
test('conflicting handoffs are never exposed as current detail',async()=>{
 const c=fixture([handoff,normalize({...handoff,next:'其他'})])
 const r=await recall(c,{scope,key:'stage',part:'handoff.next'})
 assert.equal(r.conflicts.length,1)
 assert.deepEqual(r.items,[])
})
test('execution checks prioritize past failures and resume prioritizes handoff',async()=>{
 const newer=normalize({...failure,kind:'success',key:'later',effective:'2026-11-01T00:00:00Z'})
 assert.equal(select([newer,failure,rule],{scope}).items[1].kind,'failure')
 assert.equal(route({scope,prompt:'从断点恢复工作'}).mode,'resume')
 const ctx=(await before({scope,prompt:'继续'},fixture([newer,handoff,failure,rule]))).context
 assert.ok(ctx.indexOf('检查分支')>0&&ctx.indexOf('检查分支')<ctx.indexOf('核实版本'))
 assert.match(ctx,/重放/)
 assert.equal(route({cwd:'D:/workspace/ov-tools',prompt:'继续'}).scope,'openviking/shared/local/v1')
 assert.equal(route({cwd:'D:/workspace',prompt:'继续'}),null)
})
test('lost checkpoint acknowledgement rechecks state and never repeats write',async()=>{
 const c=fixture([])
 let calls=0
 c.api=async(url,p,x)=>{calls++;c.files.set(x.uri.split('/').pop(),x.content);throw Error('response lost')}
 const r=await write(c,handoff,true)
 assert.equal(r.verified,true)
 assert.equal(r.recovered,true)
 assert.equal((await write(c,handoff,true)).op,'SKIP')
 assert.equal(calls,1)
 const offline=fixture([],async()=>{throw Error('offline')})
 await assert.rejects(write(offline,handoff,true))
})
