// Maintainer-only. Never called by hooks or MCP. Stage reviewed public content in a
// separate DrivingSDK-KB-shaped directory, retaining the original release snapshot.
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {hash,sensitive} from './policy.mjs'
import {client} from './client.mjs'
const root='viking://resources/DrivingSDK'
const upstream='https://gitcode.com/Ascend/DrivingSDK.git'
const check=(v,why)=>{if(!v)throw Error(why)}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',timeout:30000,windowsHide:true}).trim()
const fileURL=new URL('./resources.json',import.meta.url)
const load=f=>JSON.parse(fs.readFileSync(f))
export function delta(current,next){
 const put=[],retired=[]
 for(const [p,d] of Object.entries(next.files)){
  if(d===current.files[p])continue
  check(!p.startsWith('v26.3.0/'),'Immutable release')
  put.push({path:p,before:current.files[p]||null,after:d})
 }
 for(const p of Object.keys(current.files))if(!Object.hasOwn(next.files,p)){
  check(p.startsWith('master/'),'Missing release or guide')
  retired.push(p)
 }
 const id=hash(JSON.stringify([current.versions,next.versions,put,retired]))
 return {id,put,retired}
}
export async function publish(c,plan,read){
 // Protect concurrent edits, including an interrupted previous delivery.
 const pending=[]
 for(const x of plan.put){
  const data=read(x.path)
  check(hash(data)===x.after,'Changed after plan')
  const uri=root+'/'+x.path
  const remote=await c.download(uri).then(hash).catch(e=>{if(e.status===404)return null;throw e})
  if(remote===x.after)continue
  check(remote===x.before,'Concurrent update: '+x.path)
  pending.push({uri,content_base64:data.toString('base64'),...(x.before?{mode:'replace',expected_sha256:x.before}:{mode:'create',if_absent:true})})
 }
 for(const op of pending){
  await c.api('/api/v1/content/batch-write',{},{root_uri:root,operations:[op],defer_processing:true,wait:false,edit_source:'agent'})
 }
 for(const x of plan.put)check(hash(await c.download(root+'/'+x.path))===x.after,'Readback mismatch: '+x.path)
 if(plan.put.length)return c.api('/api/v1/content/reindex',{},{uri:root,mode:'semantic_and_vectors',force:false,wait:false})
}
async function main(){
 const [dir,action,id]=process.argv.slice(2)
 const registry=load(fileURL),current=registry.DrivingSDK
 const refs=git('ls-remote',upstream,'refs/heads/master','refs/tags/v26.3.0','refs/tags/v26.3.0^{}')
 const heads=Object.fromEntries(refs.split(/\r?\n/).map(line=>line.split(/\s+/).reverse()))
 const rev=heads['refs/heads/master']
 check((heads['refs/tags/v26.3.0^{}']||heads['refs/tags/v26.3.0'])===current.versions['v26.3.0'],'Release tag moved. Review required.')
 check(/^[a-f0-9]{40}$/.test(rev),'Missing master')
 if(!dir){
  console.log({archived:current.versions.master,upstream:rev,status:rev===current.versions.master?'current':'review required'})
  return
 }
 const base=path.resolve(dir),src=path.join(base,'work/source'),docs=path.join(base,'DrivingSDK')
 const meta=load(path.join(base,'work/meta.json'))
 check(git('-C',src,'rev-parse','HEAD')===rev&&meta.master.rev===rev&&!git('-C',src,'status','--porcelain'),'Wrong or dirty staging checkout')
 const read=p=>fs.readFileSync(path.join(docs,p))
 const next={versions:{...current.versions,master:rev},files:{}}
 const names=fs.readdirSync(docs,{recursive:true}).map(p=>p.replaceAll('\\','/')).sort()
 for(const p of names){
  const stat=fs.lstatSync(path.join(docs,p))
  check(!stat.isSymbolicLink(),'No links in staging')
  if(stat.isDirectory())continue
  check(stat.isFile()&&p.split('/').every(x=>/^[a-z0-9_][a-z0-9_.+\[\]-]*$/i.test(x)),'Unsafe stage path')
  check(Object.hasOwn(current.files,p)||/^master\/.+\.(md|png|jpg|gif)$/i.test(p),'Unsupported addition')
  const data=read(p)
  if(p.endsWith('.md')&&hash(data)!==current.files[p])check(!sensitive.test(data.toString()),'Review sensitive content in '+p)
  next.files[p]=hash(data)
 }
 for(const prefix of ['master','v26.3.0']){
  for(const [origin,img] of meta[prefix].refs){
   check(next.files[prefix+'/'+origin]&&next.files[prefix+'/'+img]===meta[prefix].original[img],'Image reference mismatch')
  }
 }
 for(const p of Object.keys(meta.master.original)){
  check(next.files['master/'+p]&&hash(fs.readFileSync(path.join(src,p)))===meta.master.original[p],'Unverified source '+p)
 }
 const plan=delta(current,next)
 console.log({id:plan.id,changed:plan.put.map(x=>x.path),retired:plan.retired})
 if(!action||!plan.put.length&&!plan.retired.length&&rev===current.versions.master)return
 check(action==='--apply'&&id===plan.id,'Review plan first')
 const task=await publish(client(),plan,read)
 if(task)console.log({task:task.task_id,status:task.status})
 check(hash(JSON.stringify(load(fileURL)))===hash(JSON.stringify(registry)),'Registry changed')
 registry.DrivingSDK=next
 const temp=new URL('./resources.json.stage-'+process.pid,import.meta.url)
 fs.writeFileSync(temp,JSON.stringify(registry,null,1)+'\n',{flag:'wx'})
 fs.renameSync(temp,fileURL)
 console.log('Check index task and review catalog before gateway refresh. Retired files are excluded, never deleted.')
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
