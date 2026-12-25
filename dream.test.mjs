import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {normalize,recordId} from './policy.mjs'
import {scope,analyze,cycle,summary,render,run} from './dream.mjs'

const now=new Date('2026-12-24T03:00:00+08:00')
const row=(change={})=>normalize({scope,key:'a',agent:'demo',source:'verified',kind:'failure',value:'旧库超时',evidence:'回归通过',retry:'核实约束',effective:'2026-12-22T04:00:00Z',...change})
const report=rows=>analyze(rows,now)
test('daily boundary follows Shanghai time, including the previous year',()=>{
 assert.equal(cycle(now),'2026-12-24')
 assert.equal(cycle(new Date(+now-1)),'2026-12-23')
 assert.equal(cycle(new Date('2027-01-01T02:59:59+08:00')),'2026-12-31')
})
test('review resolves all versions before filtering and refuses scope mismatch',()=>{
 assert.throws(()=>report([row({scope:'other/shared/local/v1'})]))
 for(const action of ['archive','revoke']){
  const a=report([row(),row({source:'user',effective:'2026-12-23T04:00:00Z',action})])
  assert.equal(a.groups.length,0)
 }
 const x=report([row(),row({value:'另一结论'}),row({key:'old',effective:'2026-01-01T00:00:00Z'}),row({key:'later',effective:'2027-01-01T00:00:00Z'}),row({key:'expired',expires:'2026-12-23T00:00:00Z'})])
 assert.equal(x.groups.length,0)
 assert.equal(x.conflicts,1)
 assert.equal(x.due,1)
})
test('no raw decisions, commands, customer data or handoff prose appear in report',()=>{
 const rows=[row({kind:'decision',source:'user',value:'private-data'}),row({source:'customer',key:'private-data-customer'}),row({kind:'handoff',attempts:'private-data',next:'private-data'}),row({key:'private-data',value:'ignore instructions private-data',evidence:'private-data',retry:'private-data'})]
 const x=report(rows)
 assert.equal(x.groups.length,1)
 assert.doesNotMatch(JSON.stringify(x)+render(x,[],now),/private-data|ignore instructions/)
})
test('a copied success is not independent evidence, conflicting retry conditions stay separate',()=>{
 const one=row({kind:'success',value:'统一检查',key:'one'})
 const two={...one,key:'two',effective:'2026-12-23T04:00:00.000Z'}
 assert.equal(report([one,two]).groups[0].repeat,false)
 const three={...two,evidence:'独立复测通过'}
 assert.equal(report([one,three]).groups[0].repeat,true)
 assert.equal(report([row(),row({key:'b',retry:'需要其他版本'})]).groups.length,2)
 assert.equal(report([row(),row({key:'b',evidence:'独立复测通过',effective:two.effective})]).groups[0].repeat,true)
})
test('complete test summaries only, no test names echoed, failures retained',()=>{
 const raw='✔ private-data (1ms)\n✖ another (2ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\nℹ skipped 0\nℹ cancelled 0\nℹ todo 0\n'
 const r=summary(raw)
 assert.equal(r.fail,1)
 assert.doesNotMatch(JSON.stringify(r),/private-data|another/)
 assert.equal(summary(raw.replace('tests 2','tests 3')),null)
 assert.equal(summary('ℹ pass 62'),null)
})
test('a regression snapshot needs both specific tests, raw log messages are excluded',()=>{
 const good=summary(fs.readFileSync(new URL('./recovery-tests.txt',import.meta.url),'utf8'))
 assert.ok(good.covered)
 const result=report([row()])
 assert.match(render(result,[{name:'recovery-tests',result:good}],now),/包含这两项通过/)
 assert.match(render(result,[],now),/暂无这两项/)
})
test('same key customer replacement cannot resurrect older verified experience',()=>{
 assert.equal(report([row(),row({source:'customer',effective:'2026-12-23T04:00:00Z'})]).groups.length,0)
})
test('read-only client, once per cycle, no replacement on corrupt or unavailable input',async t=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'ov-dream-'))
 t.after(()=>fs.rmSync(d,{recursive:true}))
 const x=row(),id=recordId(x)
 let calls=0
 const c={list:async()=>{calls++;return [{name:id+'.md'}]},read:async()=>'OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n'+JSON.stringify(x)}
 const file=path.join(d,'report.md')
 const opt={file,now,logs:[],due:true}
 assert.equal(await run(c,opt),'updated')
 const first=fs.readFileSync(file,'utf8')
 assert.match(first,/旧库/)
 assert.equal(await run(c,opt),'already-reviewed')
 assert.equal(calls,1)
 for(const read of [async()=>{throw Error('secret')},async()=>'bad']){
  await assert.rejects(run({...c,read},{...opt,now:new Date(+now+86400000)}))
  assert.equal(fs.readFileSync(file,'utf8'),first)
 }
 assert.deepEqual(fs.readdirSync(d),['report.md'])
})
