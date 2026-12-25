import fs from 'node:fs'
import {client,pool} from './client.mjs'
import {hash} from './policy.mjs'
const c=client(),lib=JSON.parse(fs.readFileSync(new URL('./resources.json',import.meta.url))).DrivingSDK
const root='viking://resources/DrivingSDK'
const ready=s=>typeof s==='string'&&s.trim().length>0&&!s.includes('is not ready]')
const task=process.argv.find(x=>/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x))
if(task){
 const t=await c.api('/api/v1/tasks/'+task)
 if(t.resource_id!==root)throw Error('Unexpected index scope')
 console.log({status:t.status,seconds:Math.round(t.processing_seconds),rebuilt:t.result?.rebuilt_records,failed:t.result?.failed_records,warnings:t.result?.warnings?.length})
}
const tree=await c.api('/api/v1/fs/tree',{uri:root,output:'original',node_limit:2000,level_limit:12,include_abstract:true,include_overview:true})
const paths=new Set(tree.filter(x=>!x.isDir).map(x=>x.rel_path))
const names=Object.keys(lib.files)
const expectedDirs=new Set([''])
for(const n of names){
 const parts=n.split('/')
 while(parts.length>1){parts.pop();expectedDirs.add(parts.join('/'))}
}
const dirs=tree.filter(x=>x.isDir&&expectedDirs.has(x.rel_path))
dirs.push({rel_path:'',abstract:await c.api('/api/v1/content/abstract',{uri:root}),overview:await c.api('/api/v1/content/overview',{uri:root})})
const counts={files:names.length,missing:names.filter(p=>!paths.has(p)).length,extra:[...paths].filter(p=>!Object.hasOwn(lib.files,p)).length,directories:expectedDirs.size,l0:dirs.filter(x=>ready(x.abstract)).length,l1:dirs.filter(x=>ready(x.overview)).length}
console.log(counts)
if(counts.missing||counts.extra||counts.l0!==counts.directories||counts.l1!==counts.directories){
 console.log('Missing summary examples',dirs.filter(x=>!ready(x.overview)||!ready(x.abstract)).slice(0,6).map(x=>x.rel_path||'/'))
 process.exitCode=1
}
if(process.argv.includes('--bytes')){
 const checked=await pool(names,4,async n=>hash(await c.api('/api/v1/content/download',{uri:root+'/'+n},undefined,AbortSignal.timeout(180000),true))===lib.files[n])
 console.log({verified:checked.filter(Boolean).length,failed:checked.filter(x=>!x).length})
 if(!checked.every(Boolean))process.exitCode=1
}
