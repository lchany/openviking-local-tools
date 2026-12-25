import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

const day=86400000
const cycle=now=>new Date(+now+5*3600000).toISOString().slice(0,10)
const choices={task:['ok','failed'],repeat:['repeat','new'],restore:['restored','blocked'],reuse:['used','skipped']}
const labels={hit:'正式记忆命中',partial:'召回不完整',error:'召回报错',task:'任务成功',repeat:'重复犯错',restore:'恢复成功',reuse:'技能复用'}
function valid(flags){
 return flags.length===4&&flags.some(x=>x!=='-')&&Object.values(choices).every((pair,i)=>flags[i]==='-'||pair.includes(flags[i]))
}
// One anonymous, verified task outcome. A retry cannot change its date or inflate totals.
export function outcome(dir,[id,...flags],now=new Date()){
 if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)||!valid(flags))throw Error('Invalid task outcome')
 const token=createHash('sha256').update(id.toLowerCase()).digest('hex')
 const file=path.join(dir,token+'.result')
 const payload=flags.join(' ')
 try{
  fs.writeFileSync(file,cycle(now)+' '+payload,{flag:'wx',mode:0o600})
  return 'recorded'
 }catch(e){
  if(e.code!=='EEXIST'||fs.readFileSync(file,'utf8').slice(11)!==payload)throw e
  return 'duplicate'
 }
}
const blank=()=>Object.fromEntries(Object.keys(labels).map(key=>[key,[0,0]]))
function add(bucket,key,yes){
 bucket[key][1]++
 if(yes)bucket[key][0]++
}
export function collect(dir,now=new Date()){
 const windows=[blank(),blank(),blank()]
 const today=cycle(now)
 const bucket=date=>{
  const age=(Date.parse(today)-Date.parse(date))/day
  if(!Number.isInteger(age)||age<0||new Date(date).toISOString().slice(0,10)!==date)throw Error('Invalid metric day')
  return age===0?windows[0]:age<=7?windows[1]:age<=14?windows[2]:null
 }
 if(!fs.existsSync(dir))return windows
 for(const name of fs.readdirSync(dir)){
  const hits=/^\d{4}-\d\d-\d\d\.hits$/.test(name)
  if(!hits&&!/^[a-f0-9]{64}\.result$/.test(name))continue
  const file=path.join(dir,name),info=fs.lstatSync(file)
  if(!info.isFile()||info.size>(hits?1048576:128))throw Error('Invalid metrics file')
  if(hits){
   const w=bucket(name.slice(0,10))
   if(!w)continue
   for(const code of fs.readFileSync(file,'utf8')){
    if(!'HNPME'.includes(code))throw Error('Invalid delivery code')
    add(w,'hit',code==='H'||code==='P')
    add(w,'partial',code==='P'||code==='M')
    add(w,'error',code==='E')
   }
  }else{
   const [date,...flags]=fs.readFileSync(file,'utf8').split(' ')
   if(!/^\d{4}-\d\d-\d\d$/.test(date)||!valid(flags))throw Error('Invalid outcome')
   const w=bucket(date)
   if(w)Object.entries(choices).forEach(([key,pair],i)=>{
    if(flags[i]!=='-')add(w,key,flags[i]===pair[0])
   })
  }
 }
 return windows
}
const ratio=([n,d])=>d?n+'/'+d+'（'+Number((100*n/d).toFixed(1))+'%）':'暂无样本'
export function table(windows,probes,now){
 const lines=['## 效果评估','','本期从北京时间 '+cycle(now)+' 03:00 起算。两个历史区间各含 7 个已结束的复盘周期。','']
 if(!windows)lines.push('本地评估数据异常，本次不报告使用率。请检查统计目录。','')
 else{
  lines.push('| 指标 | 本期至今 | 前 7 期 | 再前 7 期 |','| --- | ---: | ---: | ---: |')
  for(const [key,label] of Object.entries(labels))lines.push('| '+label+' | '+windows.map(w=>ratio(w[key])).join(' | ')+' |')
  lines.push('','前三项以网关已记录的自动召回为分母。最终内容含有效且未到复核期的正式记录即为命中。部分命中也计入召回不完整。','',
   '后四项只使用有对应结论的任务反馈。重复犯错按已判定的新旧错误样本计算，恢复和技能复用只统计适用任务。未反馈的项目不进入分母。','')
  const recent=windows[0].error[0]+windows[1].error[0]
  const combined=k=>windows[0][k][0]+windows[1][k][0]
  if(combined('partial'))lines.push('本期及前 7 期有 '+combined('partial')+' 次不完整召回。结合预算覆盖、冲突及旧库状态核查，命中率不能说明相关性。','')
  if(!windows[0].task[1]&&!windows[1].task[1])lines.push('本期及前 7 期没有任务验收反馈，无法评估改进效果。','')
  if(combined('repeat'))lines.push('存在重复错误反馈。下次审核请核对相关失败经验是否能在执行前召回。','')
  if(recent)lines.push('本期及前 7 期出现 '+recent+' 次召回报错，先核查正式库连接和网关状态。','')
 }
 lines.push('### 当前记录的预算覆盖','',
  '使用本次读取的正式记录，在内存中按四种模式重算排序与最终打包。分母为当前有效且未到复核期的记录数。此项不计入实际调用。','',
  '| 编辑 | 编程 | 接续 | 排障 |','| ---: | ---: | ---: | ---: |',
  '| '+['edit','code','resume','debug'].map(k=>ratio(probes[k])).join(' | ')+' |','')
 if(Object.values(probes).some(([n,d])=>n<d))lines.push('部分模式无法容纳全部记录。遇到遗漏提示时按范围和 key 回查，超长记录按字段读取。','')
 return lines
}
