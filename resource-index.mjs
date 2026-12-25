// Rebuild only after the archive has been read back from OpenViking.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
const dir=path.resolve(import.meta.dirname,'../DrivingSDK-KB')
const load=n=>JSON.parse(fs.readFileSync(path.join(dir,'work',n+'.json')))
const files=load('verified'),meta=load('meta')
const versions=Object.fromEntries(Object.entries(meta).map(([v,m])=>[v,m.rev]))
for(const [name,digest] of Object.entries(files)){
 if(!/^[\w.+\[\]/-]+$/.test(name)||name.split('/').some(x=>!x||x.startsWith('.')))throw Error('Unsafe path')
 const data=fs.readFileSync(path.join(dir,'DrivingSDK',name))
 if(createHash('sha256').update(data).digest('hex')!==digest)throw Error('Unverified '+name)
}
const library={versions,files}
const dest=new URL('resources.json',import.meta.url)
const catalog=fs.existsSync(dest)?JSON.parse(fs.readFileSync(dest)):{}
catalog.DrivingSDK=library
fs.writeFileSync(dest,JSON.stringify(catalog,null,1)+'\n')
