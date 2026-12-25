import test from 'node:test'
import assert from 'node:assert/strict'
import {delta,publish} from './resource-update.mjs'
import {hash} from './policy.mjs'
const old={versions:{master:'a'},files:{'master/a.md':hash('before'),'master/gone.md':hash('gone'),'v26.3.0/f.md':hash('constant')}}
const content={'master/a.md':'after','master/new.png':'new'}
const read=p=>Buffer.from(content[p])
const next={versions:{master:'b'},files:{'master/a.md':hash('after'),'master/new.png':hash('new'),'v26.3.0/f.md':hash('constant')}}
const plan=delta(old,next)
function fake(){
 const files=new Map([['master/a.md',Buffer.from('before')]])
 const name=uri=>uri.slice('viking://resources/DrivingSDK/'.length)
 const calls=[]
 return {calls,files,download:async uri=>{
  if(!files.has(name(uri)))throw Object.assign(Error('missing'),{status:404})
  return files.get(name(uri))
 },api:async(url,params,body)=>{
  calls.push(url)
  if(url.endsWith('/reindex'))return {status:'accepted'}
  assert.equal(url,'/api/v1/content/batch-write')
  const [op]=body.operations
  const p=name(op.uri)
  if(files.has(p))assert.equal(op.expected_sha256,hash(files.get(p)))
  else assert.equal(op.if_absent,true)
  files.set(p,Buffer.from(op.content_base64,'base64'))
 }}
}
test('diff is content-based, preserves releases and retires removed paths',()=>{
 assert.deepEqual(plan.retired,['master/gone.md'])
 assert.equal(plan.put.length,2)
 assert.deepEqual(delta(old,old).put,[])
 assert.throws(()=>delta(old,{...old,files:{}}))
 assert.throws(()=>delta(old,{...old,files:{...old.files,'v26.3.0/f.md':'changed'}}))
})
test('partial delivery is recovered by hash; conflicts abort before writing',async()=>{
 const c=fake()
 c.files.set('master/new.png',Buffer.from('external'))
 await assert.rejects(publish(c,plan,read),/Concurrent/)
 assert.equal(c.calls.length,0)
 c.files.set('master/new.png',read('master/new.png'))
 await publish(c,plan,read)
 assert.deepEqual(c.calls,['/api/v1/content/batch-write','/api/v1/content/reindex'])
 assert.deepEqual(c.files.get('master/a.md'),read('master/a.md'))
})
test('readback proof required before reindex; staging drift rejected',async()=>{
 const c=fake()
 await assert.rejects(publish(c,plan,()=>Buffer.from('edited')),/Changed/)
 assert.equal(c.calls.length,0)
 c.api=async url=>c.calls.push(url)
 await assert.rejects(publish(c,plan,read),/Readback/)
 assert.ok(!c.calls.some(x=>x.endsWith('reindex')))
})
