// Synthetic, public-only queries. Never writes production metrics.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {pool} from './client.mjs'
import {cost} from './policy.mjs'
process.env.OV_METRICS_OFF='1'
const dir=process.argv.includes('--installed')?path.join(os.homedir(),'.openviking/gateway'):import.meta.dirname
const {before,processRequest}=await import(pathToFileURL(path.join(dir,'gateway.mjs')))
const {records}=JSON.parse(fs.readFileSync(new URL('../Ascend-Documents/manifest.json',import.meta.url)))
const tests=records.map(x=>[x.query,'huawei-ascend',x.uri.split('huawei-ascend/')[1]+'/'])
tests.push(['msOpProf 仿真性能数据','huawei-ascend','operators/01-'],['Ascend C DoubleBuffer','huawei-ascend','operators/02-'],['fusion_switch_file','huawei-ascend','operators/03-'],['FlashAttentionScore op_kernel','ascend-kernels',''],['msSanitizer','huawei-ascend','operators/05-'])
const results=await pool(tests,2,async ([prompt,library,prefix],i)=>{
 const r=await before({prompt,cwd:path.join(import.meta.dirname,'../Ascend-Documents')})
 const matches=r.context.split('\n').slice(1).map(x=>JSON.parse(x))
 const hit=matches.find(x=>x.library===library&&x.path?.startsWith(prefix))
 if(!hit||cost(r.context)>850){console.log('miss',i+1,r.resourceStatus,matches.map(x=>x.title));return false}
 const source=await processRequest({name:'resource_read',arguments:{library,path:hit.path,start:hit.line||1,limit:1}})
 return !!source.sha256&&source.path===hit.path
})
console.log({matchedAndRead:results.filter(Boolean).length,total:results.length})
assert.ok(results.every(Boolean))
const req=(name,arguments_)=>processRequest({name,arguments:arguments_})
const library='huawei-ascend'
const list=await req('resource_list',{library,summaries:true})
assert.ok(list.entries.some(x=>x.path==='cann'))
const grep=await req('resource_grep',{library,path:'cann/9.2.0/hccl-intro',pattern:'HCCL'})
assert.ok(grep.matches.length)
const images=await req('resource_list',{library,path:'operators/05-debugging'})
const img=await req('resource_image',{library,path:images.entries.find(x=>x.path.endsWith('.png')).path})
assert.ok(img.data&&img.mimeType==='image/png')
assert.ok((await req('reference_skill',{})).text.includes('ov-reference-library'))
console.log('Ascend directories, grep, image and verified archive skill OK')
