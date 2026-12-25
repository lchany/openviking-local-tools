// Offline tests only. All indexes, records and resource bytes are synthetic.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import {hash} from './policy.mjs'

const here=import.meta.dirname
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-source-test-'))
const src=path.join(temp,'ov-tools')
const native=process.argv.includes('--with-dsh')
const save=(p,b)=>{
 fs.mkdirSync(path.dirname(p),{recursive:true})
 fs.writeFileSync(p,b,{flag:'wx'})
}
const json=(name,obj)=>save(path.join(src,name),JSON.stringify(obj))
try{
 fs.mkdirSync(src)
 const scripts=fs.readdirSync(here).filter(n=>n.endsWith('.mjs')&&n!=='archive-test.mjs')
 for(const name of scripts.concat('SKILL.md'))fs.copyFileSync(path.join(here,name),path.join(src,name))
 const scope='openviking/shared/local/v1'
 json('bindings.json',{workspaces:{'D:/workspace/ov-tools':scope},topics:{OpenViking:scope,ExampleA:null,ExampleB:null,ExampleC:null}})
 json('governed.json',{rows:{}})
 json('governance-settings.json',{groups:[['a','b']],oneOff:'c',cases:['fixture']})
 const review={review:{temporary:[],changes:['a','b','c','d','e']},examples:[['d','e','exact']]}
 json('review.json',review)
 const evidence=Object.fromEntries(['a','b','c','d','e'].map(key=>[key,{k:key<'d'?'preferences':'events',folder:'demo',projects:[],mixedVersions:[],body:hash(key)}]))
 json('inventory.json',{...review,time:'2026-01-01T00:00:00Z',evidence,categories:{fixture:{read:5,documents:5,errors:0}},quality:{read:5}})
 save(path.join(src,'recovery-tests.txt'),['✔ optional search failure preserves constraints without leaking errors (1ms)','✔ legacy time limit also applies to the relaxed search (1ms)','ℹ tests 2','ℹ pass 2','ℹ fail 0','ℹ cancelled 0','ℹ skipped 0','ℹ todo 0'].join('\n'))
 const api='master/docs/zh/api/context/knn_query[beta].md'
 const docs={
  [api]:'\n\n\n\n\nmx_driving.knn_query( synthetic )\n测试占位哨兵值 idx=-1, 1e5',
  'master/docs/zh/api/context/knn.md':'synthetic master fixture',
  'v26.3.0/docs/zh/api/context/knn.md':'synthetic release fixture',
  'Environment.md':'synthetic fixture for release navigation only',
  'master/docs/assets/driving-sdk-banner.png':Buffer.alloc(9000,42)
 }
 for(const [file,data] of Object.entries(docs))save(path.join(temp,'DrivingSDK-KB/DrivingSDK',file),data)
 json('resources.json',{DrivingSDK:{versions:{master:'dev','v26.3.0':'release'},files:Object.fromEntries(Object.entries(docs).map(([name,data])=>[name,hash(data)]))}})
 const dir='cann/9.2.0/hccl-intro'
 json('ascend.json',{'huawei-ascend':{versions:{},groups:[{dir,title:'fixture',query:'HCCL 集合通信'}],files:{[dir+'/fixture.md']:hash('placeholder')}}})
 const home=path.join(temp,'home')
 save(path.join(home,'.openviking/ovcli.conf'),JSON.stringify({url:'http://fixture.invalid',api_key:'offline-fixture',plugin:{}}))
 const extra=['filter.test.mjs','rollback.test.mjs']
 const run=(names,env)=>{
  const result=spawnSync(process.execPath,['--test','--test-reporter=spec',...names],{cwd:src,env:{...env,OV_METRICS_OFF:names===extra?'1':'0',OV_WORKSPACE:temp},stdio:'inherit'})
  if(result.error)throw result.error
  if(result.status!==0)process.exitCode=1
 }
 run(scripts.filter(n=>n.endsWith('.test.mjs')&&!extra.includes(n)),{...process.env,HOME:home,USERPROFILE:home})
 if(native)run(extra,process.env)
}finally{
 if(path.dirname(temp)!==path.resolve(os.tmpdir())||!path.basename(temp).startsWith('ov-source-test-'))throw Error('Unexpected temp directory')
 fs.rmSync(temp,{recursive:true})
}
