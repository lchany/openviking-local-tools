// Does not write OpenViking. Resolve one audited candidate on demand.
import {client,home,pool} from './client.mjs'
import {hash,sensitive} from './policy.mjs'
import fs from 'node:fs'
const review=JSON.parse(fs.readFileSync(new URL('review.json',import.meta.url),'utf8'))
const ledger=JSON.parse(fs.readFileSync(new URL('governed.json',import.meta.url),'utf8')).rows
const ids=new Set([...Object.values(review.review).flat(),...review.examples.flatMap(([a,b])=>[a,b])])
const refs=process.argv.slice(2)
if(!refs.length){
 console.log({candidates:ids.size,pairs:review.examples.length,signals:Object.fromEntries(Object.entries(review.review).map(([k,v])=>[k,v.length]))})
}else{
 if(refs.length>2||refs.some(ref=>!Object.hasOwn(ledger,ref)&&!ids.has(ref)))throw Error('Use one or two IDs from governed.json or review.json')
 const c=client()
 const docs=[]
 for(const kind of ['entities','events','preferences']){
  const lst=await c.list(home+'/memories/'+kind,{recursive:true})
  docs.push(...lst)
  if(kind==='events')docs.push(...(await pool(lst.filter(x=>x.isDir&&x.rel_path.split('/').length===3),3,x=>c.list(x.uri))).flat())
 }
 for(const ref of refs){
  const found=docs.find(d=>!d.isDir&&hash(d.uri).slice(0,14)===ref)
  if(!found){console.log({ref,missing:true});continue}
  const raw=await c.read(found.uri)
  const flags=Object.keys(review.review).filter(k=>review.review[k].includes(ref))
  console.log({ref,flags,action:ledger[ref]?.action,unchanged:ledger[ref]?.body===hash(raw),modified:found.modTime,category:found.uri.split('/memories/')[1]?.split('/')[0],chars:raw.length,
   reviewAtSource:sensitive.test(raw)?'sensitive':found.uri})
 }
}
