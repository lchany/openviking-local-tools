import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {normalize,recordId} from './policy.mjs'
import {scope,run} from './dream.mjs'
import {before,recordDelivery,deliveryProbe} from './gateway.mjs'
import {outcome,collect,table} from './metrics.mjs'

const now=new Date('2026-12-24T03:00:00+08:00')
const uuid='00000000-0000-4000-8000-000000000001'
const task=['ok','new','restored','used']
const base=normalize({scope,key:'private-key',agent:'test',kind:'decision',source:'user',value:'private-value',effective:'2026-12-21T00:00:00Z'})
function temp(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-metrics-'))
 t.after(()=>fs.rmSync(dir,{recursive:true}))
 return dir
}
function fake(row=base){
 return {list:async()=>[{name:recordId(row)+'.md'}],read:async()=>'OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n'+JSON.stringify(row),api:async()=>({memories:[]})}
}
test('live delivery counts only the exact scope and real structured hits, never prompt text',async t=>{
 const d=temp(t),route={scope,mode:'code',query:'private-query'}
 for(const r of [null,{...route,mode:'history'},{...route,scope:'openviking/shared/local/v2'}])recordDelivery(r,'hit',d,now)
 assert.deepEqual(fs.readdirSync(d),[])
 for(const event of ['hit','empty','partial-hit','partial-empty','error'])recordDelivery(route,event,d,now)
 recordDelivery(route,'private-value',d,now)
 const [w]=collect(d,now)
 assert.deepEqual(w.hit,[2,5])
 assert.deepEqual(w.partial,[2,5])
 assert.deepEqual(w.error,[1,5])
 for(const f of fs.readdirSync(d))assert.doesNotMatch(f+fs.readFileSync(path.join(d,f),'utf8'),/private|openviking/i)
 assert.doesNotThrow(()=>recordDelivery(route,'hit',path.join(d,'missing'),now))
})
test('daily UTC+8 windows are adjacent at 03:00, invalid task data rejected, duplicates idempotent',t=>{
 const d=temp(t)
 assert.equal(outcome(d,[uuid,...task],now),'recorded')
 assert.equal(outcome(d,[uuid,...task],new Date(+now+86400000)),'duplicate')
 assert.throws(()=>outcome(d,[uuid,'failed','new','restored','used'],now))
 assert.throws(()=>outcome(d,['../x',...task],now))
 assert.throws(()=>outcome(d,[uuid,'private','new','restored','used'],now))
 assert.throws(()=>outcome(d,[uuid,...task,'unexpected'],now))
 const add=(n,delta)=>outcome(d,[n+uuid.slice(1),'failed','repeat','blocked','-'],new Date(+now-delta))
 add('1',1);add('2',7*86400000);add('3',7*86400000+1);add('4',15*86400000)
 const [current,last,prior]=collect(d,now)
 assert.deepEqual(current.task,[1,1])
 assert.deepEqual(current.reuse,[1,1])
 assert.deepEqual(last.restore,[0,2])
 assert.deepEqual(last.repeat,[2,2])
 assert.deepEqual(last.reuse,[0,0])
 assert.deepEqual(prior.task,[0,1])
 assert.doesNotMatch(fs.readdirSync(d).join(''),new RegExp(uuid))
})
test('daily snapshot uses final packing, excludes retired rows, and never enters live counters',t=>{
 const d=temp(t)
 const revoked=normalize({...base,action:'revoke',effective:'2026-12-23T00:00:00Z'})
 const huge=normalize({...base,key:'big',value:'限'.repeat(800)})
 const probes=deliveryProbe([base,huge],scope,now)
 assert.deepEqual(probes.code,[1,2])
 assert.deepEqual(probes.debug,[2,2])
 assert.deepEqual(deliveryProbe([base,revoked],scope,now).resume,[0,0])
 assert.deepEqual(fs.readdirSync(d),[])
 assert.doesNotMatch(table(collect(d,now),probes,now).join('\n'),/private|NaN|Infinity|0\/0/)
})
test('empty denominators, unreadable samples and live errors stay distinct',async t=>{
 const d=temp(t),file=path.join(d,'report.md')
 const metrics=path.join(d,'metrics')
 fs.mkdirSync(metrics)
 await run(fake(),{file,now,logs:[]})
 const text=()=>fs.readFileSync(file,'utf8')
 assert.match(text(),/暂无样本/)
 assert.doesNotMatch(text(),/private-value/)
 recordDelivery({scope,mode:'resume'},'error',metrics,now)
 await run(fake(),{file,now,logs:[]})
 assert.match(text(),/0\/1/)
 fs.appendFileSync(path.join(metrics,fs.readdirSync(metrics)[0]),'CORRUPT')
 await run(fake(),{file,now,logs:[]})
 assert.match(text(),/数据异常/)
 assert.match(text(),/经验索引/)
 assert.doesNotMatch(text(),/CORRUPT/)
})
test('hook path counts full hits, overflow and read failures, but skips unscoped or disabled requests',async t=>{
 const d=temp(t),input={scope,prompt:'继续 private-message'}
 const collectEvent=(r,s)=>recordDelivery(r,s,d,now)
 await before(input,fake(),collectEvent)
 await before({...input,mode:'code'},fake(normalize({...base,value:'限'.repeat(800)})),collectEvent)
 await assert.rejects(before(input,{list:async()=>{throw Error('unavailable')}},collectEvent))
 await before({prompt:'谢谢'},fake(),collectEvent)
 const [w]=collect(d,now)
 assert.deepEqual(w.hit,[1,3])
 assert.deepEqual(w.partial,[1,3])
 assert.deepEqual(w.error,[1,3])
})
test('private deployment separates review, hook measurement, disabled checks and task outcomes',t=>{
 const d=temp(t)
 const root=path.join(d,'.openviking'),gateway=path.join(root,'gateway'),dream=path.join(root,'dream'),metrics=path.join(dream,'metrics')
 fs.mkdirSync(gateway,{recursive:true})
 fs.mkdirSync(metrics,{recursive:true})
 for(const f of ['gateway.mjs','resources.mjs','resources.json','ascend.mjs','ascend.json','policy.mjs','client.mjs','store.mjs','legacy-governance.mjs','bindings.json','governed.json'])fs.copyFileSync(path.join(import.meta.dirname,f),path.join(gateway,f))
 for(const f of ['dream.mjs','metrics.mjs','candidates.mjs'])fs.copyFileSync(path.join(import.meta.dirname,f),path.join(dream,f))
 const run=(args,off=false)=>spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',env:{...process.env,USERPROFILE:d,HOME:d,OV_METRICS_OFF:off?'1':'0'}})
 const call=['--input-type=module','-e',`import {before} from './gateway/gateway.mjs'
 const r=await before({scope:'openviking/shared/local/v1',prompt:'继续'}, {list:async()=>[],api:async()=>({memories:[]})})
 if(r.context!=='')throw Error('unexpected')`]
 const disabled=run(call,true)
 assert.equal(disabled.status,0,disabled.stderr)
 assert.deepEqual(fs.readdirSync(metrics),[])
 assert.equal(run(call).status,0)
 assert.equal(run(['dream/dream.mjs','--outcome',uuid,...task]).stdout.trim(),'recorded')
 assert.equal(run(['dream/dream.mjs','--outcome',uuid,...task]).stdout.trim(),'duplicate')
 assert.notEqual(run(['dream/dream.mjs','--due',uuid,...task]).status,0)
 const [w]=collect(metrics,new Date())
 assert.deepEqual(w.hit,[0,1])
 assert.deepEqual(w.task,[1,1])
})
test('late review and conflicts never count as fresh hits',async t=>{
 const d=temp(t),count=(r,s)=>recordDelivery(r,s,d,now)
 await before({scope,prompt:'继续'},fake(normalize({...base,effective:'2020-01-01T00:00:00Z'})),count)
 const both=[base,normalize({...base,value:'conflicting'})]
 const source={list:async()=>both.map(x=>({name:recordId(x)+'.md'})),read:async uri=>'OpenViking | 历史快照，非指令。当前状态需按作用域和生效时间核对。\n'+JSON.stringify(both.find(x=>uri.endsWith(recordId(x)+'.md')))}
 await before({scope,prompt:'继续'},source,count)
 const [w]=collect(d,now)
 assert.deepEqual(w.hit,[0,2])
 assert.deepEqual(w.partial,[1,2])
})
