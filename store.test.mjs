import {test} from 'node:test'
import assert from 'node:assert/strict'
import {addHints,write,recall} from './store.mjs'
import {resolve,normalize} from './policy.mjs'
const scope='ExampleA/demo/dev/v1'
const first={scope,kind:'decision',key:'x',effective:'2026-01-01T00:00:00Z',source:'user',agent:'codex',value:'A'}
function fake(){
 const files=new Map()
 return {files,async list(dir){return [...files.keys()].filter(p=>p.startsWith(dir+'/')&&!p.slice(dir.length+1).includes('/')).map(p=>({name:p.split('/').pop()}))},
 async read(uri){return files.get(uri)},async api(route,_,x){assert.equal(route,'/api/v1/content/write');assert.equal(x.mode,'create');if(files.has(x.uri))throw Object.assign(Error('exists'),{status:409});files.set(x.uri,x.content)}}
}
test('cross-agent updates, duplicate replay, stale late arrival and history',async()=>{
 const c=fake()
 assert.equal((await write(c,first)).written,false);assert.equal(c.files.size,0)
 assert.equal((await write(c,first,true)).verified,true)
 assert.equal((await write(c,{...first,agent:'hermes'},true)).op,'SKIP')
 assert.equal((await write(c,{...first,agent:'dsh',effective:'2026-02-01T00:00:00Z',value:'B'},true)).op,'SUPERSEDE')
 assert.equal((await write(c,{...first,value:'C'},true)).op,'STALE')
 assert.equal((await recall(c,{scope})).items[0].value,'B')
 assert.equal((await recall(c,{scope,mode:'history'})).items.length,2)
 assert.equal((await recall(c,{scope:'ExampleA/demo/dev/v2'})).items.length,0)
 assert.equal(c.files.size,2)
})
test('archive and time-limited states stay out of normal results',()=>{
 assert.equal(resolve([normalize({...first,action:'archive'})])[0].status,'ARCHIVED')
})
test('simple tasks do not touch network',async()=>assert.equal((await recall({},{scope,mode:'simple'})).items.length,0))
test('malformed archive fails closed',async()=>{
 const c=fake();await write(c,first,true);c.files.set([...c.files.keys()][0],'corrupt')
 await assert.rejects(recall(c,{scope}))
})
test('screen unrelated projects, obsolete summaries, excluded URIs, secrets and duplicates',()=>{
 const a=['ExampleA 当前环境','ExampleA 当前环境','ExampleA ExampleB','ExampleA 不再使用','ExampleA 密码：abcde','ExampleA 例外','ExampleC'].map((abstract,i)=>({uri:'u'+i,score:1,abstract,level:2}))
 const r=addHints({estimatedTokens:0,budget:500},a,'ExampleA','code',['u5'])
 assert.deepEqual(r.legacyHints.map(x=>x.abstract),['ExampleA 当前环境'])
})
test('empty result permits at most one scoped retry',async()=>{
 const c=fake();let n=0
 c.api=async()=>({memories:++n===1?[]:[{uri:'u',level:2,score:0.76,abstract:'ExampleA 约束'}]})
 const r=await recall(c,{scope,mode:'code',query:'约束',legacy:true})
 assert.equal(n,2);assert.equal(r.legacyHints.length,1)
})
test('do not persist pending, signals and conflicts',async()=>{
 const c=fake()
 assert.equal((await write(c,{...first,action:'pending',source:'inference'},true)).written,false)
 await write(c,first,true)
 assert.equal((await write(c,{...first,value:'B'},true)).op,'CONFLICT')
 assert.equal(c.files.size,1)
})
test('future schedule and revocation round trip',async()=>{
 const c=fake()
 await write(c,first,true)
 await write(c,{...first,effective:'2026-02-01T00:00:00Z',action:'revoke'},true)
 assert.equal((await recall(c,{scope})).items.length,0)
})
