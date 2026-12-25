import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
export const home='viking://~'
export function sameConnection(config){
 const cfg=JSON.parse(fs.readFileSync(path.join(os.homedir(),'.openviking','ovcli.conf'),'utf8'))
 return config.baseUrl===cfg.url.replace(/\/$/,'')&&config.apiKey===cfg.api_key&&
  (config.account||'')===(cfg.account||'')&&(config.user||'')===(cfg.user||'')
}
export function client(){
 const cfg=JSON.parse(fs.readFileSync(path.join(os.homedir(),'.openviking','ovcli.conf'),'utf8'))
 const base=new URL(cfg.url)
 if(!['https:','http:'].includes(base.protocol)||base.username||base.password||!cfg.api_key)throw Error('Invalid OV configuration')
 async function api(route,params={},data,signal,binary=false){
  const u=new URL(route,base)
  if(!route.startsWith('/')||u.origin!==base.origin)throw Error('Unexpected route')
  u.search=new URLSearchParams(params)
  const request={headers:{Authorization:'Bearer '+cfg.api_key,'Content-Type':'application/json'},redirect:'error',signal:signal??AbortSignal.timeout(20000)}
  if(data)Object.assign(request,{method:'POST',body:JSON.stringify(data)})
  const r=await fetch(u,request)
  if(!r.ok)throw Object.assign(Error('OpenViking HTTP '+r.status),{status:r.status})
  if(binary)return Buffer.from(await r.arrayBuffer())
  const x=await r.json()
  if(x.error||x.status==='error')throw Error('OpenViking rejected request')
  return x.result??x
 }
 const list=(uri,more={})=>api('/api/v1/fs/ls',{uri,output:'original',limit:10000,node_limit:10000,...more})
 const read=(uri,signal)=>api('/api/v1/content/read',{uri},undefined,signal)
 const download=uri=>api('/api/v1/content/download',{uri},undefined,undefined,true)
 return {api,list,read,download,cfg:cfg.plugin||{}}
}
export async function pool(items,n,job){
 let cursor=0
 const out=[]
 await Promise.all(Array.from({length:n},async()=>{while(cursor<items.length){const i=cursor++;out[i]=await job(items[i],i)}}))
 return out
}
