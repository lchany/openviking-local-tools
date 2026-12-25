import {client,home} from './client.mjs'
import {recall} from './store.mjs'
import {cost} from './policy.mjs'
const c=client()
const runs=[]
for(const [project,mode,q] of [['ExampleA','resume','接续工作'],['ExampleA','debug','性能优化'],['ExampleB','code','项目约束'],['ExampleC','resume','项目进展'],['ExampleD','debug','环境配置'],['ExampleE','code','训练'],['OpenViking','code','记忆管理'],['OpenViking','edit','配置']]){
 const x=await c.api('/api/v1/search/find',{},{
  target_uri:home+'/memories',query:project+' '+q,limit:12,score_threshold:c.cfg.scoreThreshold,read_content:false,telemetry:false
 })
 const a=x.memories||[]
 const r=await recall({...c,list:async()=>[],api:(route,params,data)=>data.score_threshold===c.cfg.scoreThreshold?x:c.api(route,params,data)},{scope:project+'/benchmark/local/v1',mode,query:q,legacy:true})
 const before=a.filter(x=>x.level===2&&x.abstract).slice(0,4)
 runs.push({mode,expanded:!!r.expanded,returned:a.length,baselineHints:before.length,baselineEstimate:before.reduce((v,x)=>v+cost({ref:'0'.repeat(14),abstract:x.abstract}),0),newHints:r.legacyHints.length,newEstimate:r.estimatedTokens,review:before.length>0&&!r.legacyHints.length})
}
console.log(JSON.stringify({timestamp:new Date().toISOString(),note:'Baseline = first four nonempty level-2 abstracts from find. Same candidates plus one fallback where expanded. Not the automatic DSH pipeline. Estimate = UTF8 bytes/2.',runs},null,2))
