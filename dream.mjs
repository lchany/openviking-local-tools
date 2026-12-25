// Read-only retrospective for this one project. No prompts, shell commands or model calls.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {proposals,review,section} from './candidates.mjs'
import {collect,outcome,table} from './metrics.mjs'
const home=path.join(os.homedir(),'.openviking')
const folder=path.join(home,'dream')
const gateway=import.meta.dirname===folder?path.join(home,'gateway'):import.meta.dirname
const source=f=>pathToFileURL(path.join(gateway,f))
const {resolve,hash}=await import(source('policy.mjs'))
const {load}=await import(source('store.mjs'))
const {client}=await import(source('client.mjs'))
const {deliveryProbe}=await import(source('gateway.mjs'))
export const scope='openviking/shared/local/v1'
const zone='Asia/Shanghai'
const day=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
export const cycle=now=>day.format(+now-3*3600000)
const cases=[
 'optional search failure preserves constraints without leaking errors',
 'legacy time limit also applies to the relaxed search'
]
export function summary(text){
 const counts={}
 for(const [,name,n] of text.matchAll(/^ℹ (tests|pass|fail|cancelled|skipped|todo) (\d+)\r?$/gm)){
  if(Object.hasOwn(counts,name))return null
  counts[name]=Number(n)
 }
 const {tests,pass,fail,cancelled,skipped,todo}=counts
 if(!Number.isSafeInteger(tests)||tests<=0||tests!==pass+fail+cancelled+skipped+todo)return null
 const passed=new Set(Array.from(text.matchAll(/^✔ (.+) \([\d.]+ms\)\r?$/gm),m=>m[1]))
 const covered=pass===tests&&passed.size===pass&&cases.every(name=>passed.has(name))
 return {tests,pass,fail,cancelled,skipped,todo,covered}
}
function readLogs(){
 return ['tests','governance-tests','gateway-tests','recovery-tests'].map(name=>{
  const file=path.join(process.env.OV_TEST_LOG_DIR||import.meta.dirname,name+'.txt')
  try{
   const info=fs.lstatSync(file)
   if(!info.isFile()||info.size>1024*1024)return {name}
   return {name,date:day.format(info.mtime),result:summary(fs.readFileSync(file,'utf8'))}
  }catch{return {name}}
 })
}
// Text is used only for comparison and fixed topic labels, never copied into reports.
function topic(r){
 const s=r.value
 if(/旧库|历史检索/.test(s)&&/超时|异常/.test(s))return '旧库检索异常'
 if(/超预算|预算溢出|记忆遗漏/.test(s))return '记忆预算'
 if(/断点|交接|回执/.test(s))return '任务接续'
 if(/跨项目|作用域/.test(s))return '项目隔离'
 if(/资料|文档|算子库/.test(s)&&/检索|召回|版本|索引/.test(s))return '资料召回'
 if(/脱敏|采集|禁止归档/.test(s))return '采集边界'
 return '其他'
}
const canonical=s=>s.normalize('NFC').trim().replace(/[。．.！!]+$/u,'').trimEnd()||s
export function analyze(rows,now){
 if(rows.some(x=>x.scope!==scope))throw Error('Scope mismatch')
 const all=resolve(rows,+now).sort((a,b)=>b.effective.localeCompare(a.effective)||a.id.localeCompare(b.id))
 const conflicts=new Set(),buckets=new Map(),controls=[]
 let due=0,protectedCount=0,handoffs=0,blocked=false
 for(const r of all){
  const fixed=['constraint','decision','preference'].includes(r.kind)
  if(fixed&&['CONFLICT','ACTIVE'].includes(r.status)){
   controls.push(r.id)
   if(r.reviewDue||r.status==='CONFLICT')blocked=true
  }
  if(r.status==='CONFLICT')conflicts.add(r.kind+':'+r.key)
  if(r.status!=='ACTIVE')continue
  if(r.reviewDue)due++
  if(fixed)protectedCount++
  if(r.kind==='handoff')handoffs++
  if(r.reviewDue||r.source!=='verified'||!['failure','success'].includes(r.kind)||!r.evidence)continue
  const key=hash(JSON.stringify([r.kind,canonical(r.value),r.kind==='failure'?canonical(r.retry):null]))
  if(!buckets.has(key))buckets.set(key,[])
  buckets.get(key).push(r)
 }
 const groups=Array.from(buckets.values(),items=>{
  const first=items[0]
  const proofs=new Set(),times=new Set()
  for(const r of items){
   const text=r.evidence.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu,'')
   if(!/[\p{L}\p{N}]/u.test(text))continue
   proofs.add(text)
   times.add(r.effective)
  }
  const repeat=proofs.size>1&&times.size>1
  const ids=items.map(x=>x.id)
  return {kind:first.kind,topic:topic(first),repeat,proofs:proofs.size,times:times.size,count:items.length,date:day.format(Date.parse(first.effective)),ids,refs:ids.slice(0,3).map(id=>id.slice(0,16))}
 })
 groups.sort((a,b)=>Number(b.repeat)-Number(a.repeat)||b.date.localeCompare(a.date))
 return {scope,controls,blocked,total:rows.length,conflicts:conflicts.size,due,protectedCount,handoffs,groups}
}
export function render(x,logs,now,states=[],metrics=[]){
 const fail=x.groups.filter(g=>g.kind==='failure'),repeat=fail.filter(g=>g.repeat)
 const items=proposals(x)
 const skills=items.filter(g=>g.draft&&states.find(s=>s.id===g.id)?.status!=='rejected')
 const lines=['# OpenViking 每日复盘','', '复盘周期 '+cycle(now)+' 03:00 起 · 北京时间',
  '生成于 '+now.toLocaleString('zh-CN',{timeZone:zone,hour12:false})+' · '+scope,'',
  '读取 '+x.total+' 条结构化记录，保护 '+x.protectedCount+' 条当前约束、决定或偏好。仅分析已验证、有效且未到复核期的成败记录。','',
  '## 今日检查','',
  '- 故障经验 '+fail.length+' 组，疑似重复 '+repeat.length+' 组，可预览的技能草稿 '+skills.length+' 组。',
  '- 冲突 '+x.conflicts+' 组，到期需复核 '+x.due+' 条，当前交接 '+x.handoffs+' 条。']
 if(x.conflicts||x.due)lines.push('- 先按范围核查冲突及复核期限，这些记录不参与提炼。')
 if(x.handoffs)lines.push('- 接续前用 resume 验证已完成状态和下一步，避免重复执行。')
 if(!x.groups.some(g=>g.kind==='success'))lines.push('- 当前没有可复核的成功经验。完成实施任务后，只有独立验收通过且有复用价值的结果才适合单独登记。')
 if(repeat.length)lines.push('- 同类失败多次出现。复核环境、重试条件与旧措施是否实际执行，再决定是否修订流程。')
 if(fail.some(g=>g.topic==='旧库检索异常')){
  lines.push('','## 网关升级时的检查项','',
   '旧库检索超时或报错时，已读取的正式约束仍需可见。检查首次查询失败和放宽阈值后的查询超时两种情况。',
   logs.some(l=>l.result?.covered)?'已存测试快照包含这两项通过记录。升级后仍需复测。':'暂无这两项均通过的完整测试快照，需复核 recovery.test.mjs。')
 }
 lines.push('',...metrics,...section(items,states),'','## 经验索引','')
 if(!x.groups.length)lines.push('暂无可提炼的经验。')
 for(const g of x.groups.slice(0,30)){
  const label=g.kind==='failure'?(g.repeat?'疑似重复故障':'故障经验'):(g.repeat?'重复成功记录':'成功经验')
  lines.push('- '+label+' · '+g.topic+' · 最近 '+g.date+' · '+g.count+' 条 · '+g.refs.map(id=>'\u0060'+id+'\u0060').join('、'))
 }
 if(x.groups.length>30)lines.push('另有 '+(x.groups.length-30)+' 组未展开。')
 lines.push('','索引使用记录 ID 前 16 位。相同结论及重试条件、不同证据和生效时间仅提示可能重复，需核对来源。','',
  '## 本地历史测试快照','', '| 文件 | 文件日期 | 通过 / 总数 | 失败 | 其他 |','| --- | --- | --- | --- | --- |')
 for(const {name,date,result:r} of logs){
  lines.push('| '+name+'.txt | '+(date||'未知')+' | '+(r?r.pass+' / '+r.tests+' | '+r.fail+' | '+(r.cancelled+r.skipped+r.todo):'未核实 | — | —')+' |')
 }
 lines.push('','快照之间可能有重复测试，不累计次数。复盘不执行测试、不读取聊天原文、不写回长期记忆、不自动启用技能。','')
 return lines.join('\n')
}
export async function run(c,{file,now=new Date(),logs,due=false,command,id}){
 if(due&&command)throw Error('Scheduled review cannot make decisions')
 if(fs.existsSync(file)){
  const header=fs.readFileSync(file,'utf8').split('\n',3)
  if(header[0]!=='# OpenViking 每日复盘')throw Error('Unrelated file')
  if(due&&header[2]?.startsWith('复盘周期 '+cycle(now)+' '))return 'already-reviewed'
 }
 const rows=await load({list:c.list,read:c.read},scope)
 if(!rows.length)throw Error('Unexpected empty scope')
 const x=analyze(rows,now),items=proposals(x),dir=path.dirname(file)
 const result=command?review(dir,items,command,id):'updated'
 if(command&&!['--approve','--reject','--reopen'].includes(command))return result
 let windows
 try{windows=collect(path.join(dir,'metrics'),now)}catch{windows=null}
 const metrics=table(windows,deliveryProbe(rows,scope,now),now)
 const text=render(x,logs??readLogs(),now,review(dir,items,'--list'),metrics)
 const temp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(temp,text,{flag:'wx',mode:0o600})
 try{fs.renameSync(temp,file)}catch(e){fs.unlinkSync(temp);throw e}
 return result
}
if(import.meta.main){
 try{
  const [mode,id,...extra]=process.argv.slice(2)
  if(mode==='--outcome'){
   console.log(outcome(path.join(folder,'metrics'),[id,...extra]))
   process.exit(0)
  }
  const single=['--due','--now','--list'].includes(mode)
  if(extra.length||(single?id!==undefined:!['--inspect','--approve','--reject','--reopen','--export'].includes(mode)||!id))throw Error('Unknown mode')
  fs.mkdirSync(folder,{recursive:true})
  const command=['--due','--now'].includes(mode)?undefined:mode
  const result=await run(client(),{file:path.join(folder,'复盘报告.md'),due:mode==='--due',command,id})
  console.log(command?JSON.stringify(result,null,2):result)
 }catch{console.error('操作未完成。请核对服务、目录、当前审核编号和状态，必要时用 --list 重新查询。');process.exitCode=1}
}
