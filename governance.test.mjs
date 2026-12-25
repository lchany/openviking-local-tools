import test from 'node:test'
import assert from 'node:assert/strict'
import {screen} from './legacy-governance.mjs'
import {hash} from './policy.mjs'
import {groups,report} from './governance-plan.mjs'
import {readFileSync} from 'node:fs'
const uri='viking://user/demo/memories/events/demo.md'
const id=hash(uri).slice(0,14)
const candidate={level:2,uri,abstract:'ExampleA 操作记录'}
function run(action,mode='code',flags=[],t='ok'){
 return screen({read:async()=>t},[candidate],mode,{[id]:{body:hash('ok'),action,flags}})
}
test('coverage of all prior and new candidates',()=>{
 const old=JSON.parse(readFileSync(new URL('review.json',import.meta.url)))
 for(const key of [...Object.values(old.review).flat(),...old.examples.flatMap(([a,b])=>[a,b])])assert.ok(report.rows[key])
 assert.equal(Object.keys(report.rows).length,report.candidates+report.extra)
})
test('aliases always have an explicit representative',()=>{
 for(const [main,...related] of groups){
  assert.equal(report.rows[main].action,'representative')
  for(const ref of related)assert.equal(report.rows[ref].representative,main)
 }
})
test('different historical events never classified as aliases',()=>{
 for(const r of Object.values(report.rows))if(r.flags.includes('distinct-event'))assert.notEqual(r.action,'alias')
})
test('per-task grants and stale runs stay out of default context',async()=>{
 for(const action of ['task-history','alias','historical-state','scope-check']){
  assert.equal((await run(action)).accepted.length,0)
  assert.equal((await run(action,'history')).accepted.length,1)
 }
})
test('mixed versions available for diagnostics only with evidence label',async()=>{
 assert.equal((await run('version-check','code',['multiple-versions'])).held.length,1)
 assert.equal((await run('version-check','debug',['multiple-versions'])).accepted[0].governance.use,'evidence-only')
})
test('multi-project hint blocked even with single-project abstract',async()=>{
 assert.equal((await run('retain-preference','debug',['cross-project'])).accepted.length,0)
})
test('changed document is flagged, never silently trusted',async()=>{
 const r=await run('alias','code',[],'changed')
 assert.equal(r.held.length,0);assert.equal(r.warnings[0].reason,'changed')
})
test('unknown records pass through without an extra read',async()=>{
 const r=await screen({},[candidate],'code',{})
 assert.equal(r.accepted.length,1)
})
test('legitimate preferences mentioning change are not deleted',async()=>{
 assert.equal((await run('retain-preference','code',['change-mention'])).accepted.length,1)
})
