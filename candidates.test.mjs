import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {normalize,recordId} from './policy.mjs'
import {scope,run,analyze,render} from './dream.mjs'
import {proposals,review} from './candidates.mjs'

const now=new Date('2026-12-24T11:00:00+08:00')
const a=normalize({scope,source:'verified',agent:'test',kind:'success',key:'first',value:'旧库超时后保留正式约束',effective:'2026-12-21T00:00:00Z',evidence:'第一轮通过'})
const b=normalize({...a,key:'second',effective:'2026-12-22T00:00:00Z',evidence:'另一轮验证通过'})
const list=rows=>proposals(analyze(rows,now))
function temp(t){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'ov-check-'))
 t.after(()=>fs.rmSync(d,{recursive:true}))
 return d
}
test('single failure can be reviewed but never exported as a skill',t=>{
 const x=list([normalize({...a,kind:'failure',retry:'复测'})])
 assert.equal(x.length,1)
 assert.equal(x[0].draft,undefined)
 const d=temp(t)
 review(d,x,'--approve',x[0].id)
 assert.throws(()=>review(d,x,'--export',x[0].id))
 assert.ok(!fs.existsSync(path.join(d,'drafts')))
})
test('reject copies, cosmetic changes and same-time successes as skill evidence',()=>{
 assert.equal(list([a]).length,0)
 assert.equal(list([a,{...b,evidence:'第 一 轮 通 过。'}]).length,0)
 assert.equal(list([a,{...b,effective:a.effective}]).length,0)
 assert.equal(list([a,b])[0].id,list([b,a])[0].id)
 assert.notEqual(list([a,b])[0].id,list([a,{...b,evidence:'复测结果不同'}])[0].id)
})
test('safe automatic previews never carry instructions from records',()=>{
 for(const value of ['旧库超时','交接','超预算','跨项目']){
  const rows=[a,b].map(r=>({...r,value:value+' private-input <run>',evidence:r.evidence+' private-input'}))
  const x=list(rows)[0]
  assert.match(x.draft,/^---\nname: ov-[a-z0-9-]+\ndescription: .+\n---/)
  const report=render(analyze(rows,now),[],now)
  assert.ok(report.includes(x.id)&&report.includes(x.draft))
  assert.doesNotMatch(report+JSON.stringify(x),/private-input|<run>/)
 }
 const other=list([a,b].map(r=>({...r,value:'未识别流程'})))[0]
 assert.equal(other.draft,undefined)
})
test('decisions bind all evidence, scope controls and procedure; no stale approval',t=>{
 const d=temp(t), x=list([a,b]),id=x[0].id
 assert.throws(()=>review(d,x,'--export',id))
 assert.throws(()=>review(d,x,'--approve','../bad'))
 assert.equal(review(d,x,'--reject',id).status,'rejected')
 assert.throws(()=>review(d,x,'--approve',id))
 assert.equal(review(d,x,'--reopen',id).status,'pending')
 assert.equal(review(d,x,'--approve',id).status,'approved')
 assert.equal(review(d,x,'--inspect',id).status,'approved')
 const added=normalize({...b,key:'control',kind:'constraint',source:'user'})
 for(const rows of [[a,b,added],[a,{...b,evidence:'新证据'}],[a,b,{...b,action:'archive',effective:'2026-12-23T00:00:00.000Z'}],[a,b,{...b,value:'冲突'}]]){
  assert.throws(()=>review(d,list(rows),'--export',id))
 }
 const target=review(d,x,'--export',id).file
 assert.equal(fs.readFileSync(target,'utf8'),x[0].draft)
 assert.equal(path.basename(path.dirname(target)),x[0].name)
 assert.equal(review(d,x,'--export',id).file,target)
 fs.writeFileSync(target,'manual')
 assert.throws(()=>review(d,x,'--export',id))
 assert.equal(fs.readFileSync(target,'utf8'),'manual')
 review(d,x,'--reopen',id)
 assert.throws(()=>review(d,x,'--export',id))
})
test('nightly review stays read-only, removes stale previews and respects rejection',async t=>{
 const d=temp(t),file=path.join(d,'report.md'),rows=[a,b]
 const c={list:async()=>rows.map(r=>({name:recordId(r)+'.md'})),read:async uri=>'OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n'+JSON.stringify(rows.find(r=>uri.endsWith(recordId(r)+'.md')))}
 const options={file,now,logs:[]}, id=list(rows)[0].id
 assert.equal((await run(c,{...options,command:'--inspect',id})).status,'pending')
 assert.deepEqual(fs.readdirSync(d),[])
 await run(c,options)
 assert.deepEqual(fs.readdirSync(d),['report.md'])
 assert.match(fs.readFileSync(file,'utf8'),/SKILL.md/)
 await run(c,{...options,command:'--reject',id})
 assert.match(fs.readFileSync(file,'utf8'),/已驳回/)
 await run(c,options)
 assert.doesNotMatch(fs.readFileSync(file,'utf8'),/SKILL.md/)
 assert.match(fs.readFileSync(file,'utf8'),/已驳回/)
 await run(c,{...options,now:new Date('2027-10-01T00:00:00Z')})
 assert.ok(!fs.readFileSync(file,'utf8').includes(id))
 await assert.rejects(run(c,{...options,command:'--approve',id,due:true}))
})
test('conflicting or overdue constraints block approval and hide generated skills',t=>{
 const dir=temp(t)
 const lock=normalize({...a,kind:'decision',source:'user',key:'control'})
 for(const extras of [[lock,{...lock,value:'另一决定'}],[{...lock,effective:'2026-01-01T00:00:00.000Z'}]]){
  const x=list([a,b,...extras])
  assert.equal(x[0].blocked,true)
  assert.equal(x[0].draft,undefined)
  assert.throws(()=>review(dir,x,'--approve',x[0].id))
 }
})
test('approval binds every reference, even beyond three visible report IDs',t=>{
 const dir=temp(t)
 const rows=[a,b,{...a,key:'c'},{...a,key:'d'}]
 const first=list(rows)
 assert.equal(first[0].refs.length,4)
 review(dir,first,'--approve',first[0].id)
 const changed=list([...rows,{...a,key:'e'}])
 assert.throws(()=>review(dir,changed,'--export',first[0].id))
 assert.equal(review(dir,changed,'--list')[0].status,'pending')
})
