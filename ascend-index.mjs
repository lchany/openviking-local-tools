// Pin only accepted public snapshots. No uploads or automatic updates.
import fs from 'node:fs'
import {client,home,pool} from './client.mjs'
import {hash} from './policy.mjs'
const c=client(),manifest=JSON.parse(fs.readFileSync(new URL('../Ascend-Documents/manifest.json',import.meta.url)))
const base=home+'/resources/docs/public/huawei-ascend'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const docs=manifest.records.map(({uri,title,query})=>{
 check(uri.startsWith(base+'/'),'Wrong document root')
 return {dir:uri.slice(base.length+1),title,query}
})
check(docs.length===28,'Review document list')
docs.push(...['01-profiling','02-ascendc','03-fusion','05-debugging'].map((p,i)=>({dir:'operators/'+p,title:['算子性能定位','Ascend C 开发与优化','融合算子','算子调试与正确性验证'][i]})))
const catalog={}
for(const [library,root,groups,total] of [
 ['huawei-ascend',base,docs,5079],
 ['ascend-kernels',home+'/resources/repos/public/huawei-ascend/operators/04-kernels',[{dir:'',title:'高性能算子源码与测试'}],500]
]){
 const tree=await c.api('/api/v1/fs/tree',{uri:root,level_limit:25,node_limit:10000,output:'original'})
 const names=tree.filter(x=>!x.isDir).map(x=>x.rel_path).sort()
 check(names.length===total&&new Set(names).size===total,'Review inventory changes')
 for(const p of names)check(/\.(md|png|jpg|gif)$/.test(p)&&!/[?#%\\\x00-\x1f]/.test(p)&&p.split('/').every(x=>x&&!x.startsWith('.'))&&groups.some(g=>!g.dir||p.startsWith(g.dir+'/')),'Unexpected file')
 for(const g of groups)check(names.some(n=>(!g.dir||n.startsWith(g.dir+'/'))&&n.endsWith('.md')),'Empty group')
 const files=await pool(names,4,async p=>{
  for(let i=0;;i++){
   try{
    const bytes=await c.api('/api/v1/content/download',{uri:root+'/'+p},undefined,AbortSignal.timeout(30000),true)
    return [p,hash(bytes)]
   }catch(e){if(i>=2||e.status===404)throw Error('Cannot verify '+p);await new Promise(r=>setTimeout(r,500))}
  }
 })
 console.log(library,files.length)
 catalog[library]={groups,versions:{},files:Object.fromEntries(files)}
}
const dest=new URL('./ascend.json',import.meta.url)
const data=JSON.stringify(catalog,null,1)+'\n'
if(fs.existsSync(dest))check(fs.readFileSync(dest,'utf8')===data,'Pinned bytes changed, review before replacement')
else fs.writeFileSync(dest,data,{flag:'wx'})
