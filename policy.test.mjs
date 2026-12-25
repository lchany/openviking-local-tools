import test from 'node:test'
import assert from 'node:assert/strict'
import {normalize,resolve,plan,select,validateScope} from './policy.mjs'
const scope='demo/main/prod/v1'
const a={scope,key:'cann',kind:'constraint',value:'8.2',source:'user',effective:'2026-10-01T00:00:00Z',agent:'codex'}
const b={...a,value:'8.5',effective:'2026-11-01T00:00:00Z',agent:'dsh'}
const now=Date.parse('2026-12-01T00:00:00Z')
const find=(items,mode='resume')=>select(items.map(normalize),{scope,mode,now,query:'cann'})
test('late old session cannot win',()=>assert.deepEqual(find([b,a]).items.map(x=>x.value),['8.5']))
test('old values only on history',()=>assert.equal(find([a,b],'history').items.find(x=>x.value==='8.2').status,'SUPERSEDED'))
test('independent projects and versions',()=>assert.equal(find([a,{...b,scope:'other/main/prod/v1'},{...b,scope:'demo/main/prod/v2'}]).items.length,1))
test('user requirement and observation coexist',()=>assert.equal(find([b,{...a,kind:'observation',source:'verified',effective:new Date(now-10000).toISOString()}]).items.length,2))
test('tool cannot set a hard constraint',()=>assert.throws(()=>normalize({...b,source:'verified'})))
test('reject secrets, noise, path traversal and invalid dates',()=>{
 for(const value of ['收到','Bearer xyzabc987654321','api_key=abc123'])assert.throws(()=>normalize({...a,value}))
 assert.throws(()=>validateScope('../x/y/z'));assert.throws(()=>normalize({...a,effective:'yesterday'}))
})
test('same event from multiple agents is a no-op',()=>assert.equal(plan([normalize(a)],normalize({...a,agent:'dsh'}),now),'SKIP'))
test('conflict at same effective time blocks use',()=>{const result=find([a,{...a,value:'8.8'}]);assert.equal(result.items.length,0);assert.equal(result.conflicts.length,1)})
test('revocation never revives old value',()=>assert.equal(find([a,{...b,action:'revoke',value:'撤销'}]).items.length,0))
test('expiration never revives old value',()=>assert.equal(find([a,{...b,expires:'2026-11-30T00:00:00Z'}]).items.length,0))
test('future update not applied prematurely',()=>assert.equal(find([a,{...b,effective:'2027-01-01T00:00:00Z'}]).items[0].value,'8.2'))
test('unverified suggestion cannot supersede an active fact',()=>assert.equal(find([a,{...b,source:'inference',action:'pending'}]).items[0].value,'8.2'))
test('trivial task skips retrieval',()=>assert.equal(find([a],'simple').items.length,0))
test('temporary progress expires',()=>assert.equal(find([{...a,kind:'progress',source:'verified'}]).items.length,0))
test('actual failures require evidence and recheck criteria',()=>assert.throws(()=>normalize({...a,kind:'failure',source:'verified'})))
test('handoff requires next action, evidence and prior attempts',()=>assert.throws(()=>normalize({...a,kind:'handoff',source:'verified'})))
test('budget overflow does not silently erase constraints',()=>{const r=find(Array.from({length:16},(_,i)=>({...b,key:'cann'+i,value:'约束'.repeat(120)+i})));assert.ok(r.overflow.length>0);assert.ok(r.estimatedTokens<=r.budget)})
test('distinct records with same key across classes remain independent',()=>assert.equal(find([a,{...b,kind:'decision'}]).items.length,2))
test('unrelated state not overwritten by old write',()=>assert.equal(plan([normalize(b)],normalize(a),now),'STALE'))
test('repeated current value after explicit change is a new decision',()=>assert.equal(plan([normalize(a),normalize(b)],normalize({...a,effective:new Date(now).toISOString()}),now),'SUPERSEDE'))
