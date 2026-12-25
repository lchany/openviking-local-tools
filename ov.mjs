import {client} from './client.mjs'
import {write,recall} from './store.mjs'
import {normalize} from './policy.mjs'
import fs from 'node:fs'
const [cmd,scope,mode,query,key,part]=process.argv.slice(2)
async function main(){
 if(cmd==='status'){
  const c=client()
  const h=await c.api('/health')
  const a=await c.list('viking://~/memories')
  return {version:h.version,healthy:h.healthy,readable:Array.isArray(a)}
 }
 if(cmd==='plan'||cmd==='commit'){
  const record=normalize(JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,'')))
  if(cmd==='plan')return write(client(),record,false)
  const [planId,operation]=process.argv.slice(3)
  if(process.argv.length!==5||!/^[a-f0-9]{64}$/.test(planId)||!operation)throw Error('Use commit <preview id> <operation>')
  return write(client(),record,true,{planId,operation})
 }
 if(cmd==='recall'||cmd==='find')return recall(client(),{scope,mode,query,key,part,legacy:cmd==='find'})
 throw Error('Use status | plan | commit | recall | find')
}
try{console.log(JSON.stringify(await main(),null,2))}
catch(e){
 const safe=/^(?:OpenViking HTTP \d+|Invalid identity|Invalid action\/source|Requires explicit decision|Invalid effective time|Invalid expiry|Sensitive record|Record mismatch|Listing potentially incomplete|Write not verified.*|Query refused|Require project\/repo\/environment\/version|Not durable information|Missing evidence, retry criteria or handoff fields|Unknown mode)$/
 console.error('OV: '+(safe.test(e.message)||['Use commit <preview id> <operation>','Changed plan'].includes(e.message)?e.message:'Check input, configuration and service. No success assumed.'))
 process.exitCode=1
}
