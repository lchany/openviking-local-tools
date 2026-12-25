// Candidate content is composed from local procedures. Source text is never executable.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

const recipes={
 '资料召回':['check-docs','验证技术资料的版本、来源及正文完整性。',[
  '使用公开样例分别测试已知版本、未收录版本和同名组件，核对路径及版本提示。',
  '回读目标行并核实来源和内容散列。对比其他版本时分列证据。',
  '模拟资料检索不可用，核对正式约束仍然可见。']],
 '采集边界':['check-capture','检查自动采集边界和脱敏。',[
  '在隔离样例中构造用户、助手、工具消息。覆盖普通消息、禁止归档和下一轮恢复。',
  '用内存接收端检查请求体，确保禁止归档的轮次和敏感字段未发送。',
  '检查只读和关闭模式，确保没有额外写入。']],
 '旧库检索异常':['check-recall','检查 OpenViking 正式记录在旧库报错或超时时是否仍可见。',[
  '用同一条模拟约束对比关闭旧库、首次检索失败和放宽阈值后超时三个场景。',
  '对照返回的约束与预期值。旧库异常时应保留正式约束，标出部分结果，并隐藏原始错误。',
  '单独模拟正式库不可读。此时停止使用召回结果，不得用旧摘要替代当前约束。']],
 '记忆预算':['check-budget','定位 OpenViking 召回或客户端打包阶段的记忆遗漏。',[
  '用超长交接和失败样例分别检查 resume 和 debug 返回的 overflow 与 omitted。',
  '比较最终注入内容，核实正式约束优先，未展示记录有索引或提示。',
  '按原 scope 和 key 分字段读取。若记录 ID 改变、出现冲突或已归档，停止拼接并重新核实。']],
 '任务接续':['check-handoff','验证 OpenViking 交接的版本选择与回执丢失后的恢复。',[
  '在隔离样例中，用同一 key 建立两个有不同生效时间的交接，验证 resume 只采用最新有效步骤。',
  '模拟写入成功但响应丢失。先按记录 ID 回读，核对冲突及当前状态，确认没有重复提交。',
  '归档模拟交接并再次召回。若旧步骤重新出现，停止接续并报告。不要重放真实操作。']],
 '项目隔离':['check-scope','核对 OpenViking 项目、目录和版本边界，排查错误召回。',[
  '用隔离样例对照已绑定目录、同名前缀的相邻目录和未绑定的父目录。',
  '保持项目名不变，分别改变仓库、环境和版本。核实四段范围之外的当前记录均未进入结果。',
  '若主题和目录冲突或跨项目摘要混入，停止依赖该结果，记录触发条件，不猜测缺失的版本。']]
}
const labels={pending:'待审核',approved:'已通过',rejected:'已驳回'}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,24)
export function proposals(x){
 return x.groups.filter(g=>g.kind==='failure'||g.repeat).map(g=>{
  const recipe=recipes[g.topic]
  const check=recipe?.[1]??'需人工核对适用条件及可复用步骤。'
  const item={kind:g.kind,topic:g.topic,check,refs:g.ids,date:g.date,proofs:g.proofs,times:g.times}
  if(g.kind==='success'&&recipe&&!x.blocked){
   item.name='ov-'+recipe[0]+'-'+digest(g.ids).slice(0,10)
   item.draft=['---','name: '+item.name,'description: 仅用于本机 OpenViking 网关 v1。'+check,'---','',
    '适用范围为 `'+x.scope+'`。先核对实际版本，仅使用隔离样例。','',
    ...recipe[2].map((line,i)=>(i+1)+'. '+line),'',
    '记录每个场景的实际结果及未覆盖项。不得把测试结果视作生产操作许可。',''].join('\n')
  }
  item.blocked=x.blocked
  item.id=digest([x.scope,x.controls,item])
  return item
 })
}
function status(dir,id){
 const file=path.join(dir,id+'.json')
 if(!fs.existsSync(file))return 'pending'
 const s=JSON.parse(fs.readFileSync(file,'utf8'))
 if(s.id!==id||!Object.hasOwn(labels,s.status))throw Error('Invalid review state')
 return s.status
}
function subdir(parent,child){
 const dir=path.join(parent,child)
 if(!fs.existsSync(dir))fs.mkdirSync(dir)
 const info=fs.lstatSync(dir)
 if(info.isSymbolicLink()||!info.isDirectory())throw Error('Unsafe directory')
 return dir
}
export function review(folder,items,command,id){
 const dir=path.join(folder,'reviews')
 if(command==='--list'&&id===undefined)return items.map(({id,kind,topic,draft,blocked})=>({id,kind,topic,blocked,hasDraft:!!draft,status:status(dir,id)}))
 const item=items.find(x=>x.id===id)
 if(!item||!/^[a-f0-9]{24}$/.test(id))throw Error('Stale or unknown candidate')
 if(command==='--inspect')return {...item,status:status(dir,id)}
 if(!['--export','--approve','--reject','--reopen'].includes(command))throw Error('Invalid review command')
 subdir(folder,'reviews')
 const lock=path.join(dir,id+'.lock')
 fs.writeFileSync(lock,'',{flag:'wx'})
 try{
  const current=status(dir,id)
  if(command==='--export'){
   if(current!=='approved'||!item.draft||item.blocked)throw Error('No approved draft')
   const file=path.join(subdir(subdir(folder,'drafts'),item.name),'SKILL.md')
   if(!fs.existsSync(file))fs.writeFileSync(file,item.draft,{flag:'wx',mode:0o600})
   else if(!fs.lstatSync(file).isFile()||fs.readFileSync(file,'utf8')!==item.draft)throw Error('Independent draft edit')
   return {id,status:current,file}
  }
  if(command==='--approve'&&item.blocked)throw Error('Review project controls first')
  if(command!=='--reopen'&&current!=='pending')throw Error('Reopen before changing review')
  const next={id,status:command==='--approve'?'approved':command==='--reject'?'rejected':'pending',time:new Date().toISOString()}
  const file=path.join(dir,id+'.json'),tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify(next)+'\n',{flag:'wx',mode:0o600})
  try{fs.renameSync(tmp,file)}catch(e){fs.unlinkSync(tmp);throw e}
  return next
 }finally{fs.unlinkSync(lock)}
}
export function section(items,states){
 const lines=['## 候选审核','']
 if(!items.length)return lines.concat('暂无可审核候选。')
 const byId=new Map(states.map(s=>[s.id,s.status]))
 const pending=items.filter(x=>(byId.get(x.id)??'pending')==='pending')
 lines.push('当前 '+items.length+' 组，待审核 '+pending.length+' 组。审核结果只保存在本机，草稿不会自动安装。','')
 const ordered=[...pending,...items.filter(x=>byId.get(x.id)&&byId.get(x.id)!=='pending')]
 for(const x of ordered.slice(0,30)){
  const state=byId.get(x.id)??'pending'
  const type=x.kind==='failure'?'故障经验':x.draft?'技能草稿':'经验待核对'
  lines.push('### '+type+' · '+x.topic+' · '+labels[state],'',
   '审核编号 `'+x.id+'` · 来源 '+x.refs.length+' 条 · 最近 '+x.date,'',
   x.check,'','去重后证据 '+x.proofs+' 份，生效时间 '+x.times+' 个。来源 ID 前缀 '+x.refs.slice(0,3).map(s=>s.slice(0,16)).join('、'),'')
  if(x.blocked)lines.push('当前约束有冲突或需复核，暂停通过和导出。','')
  else if(x.draft&&state!=='rejected')lines.push('SKILL.md 预览','','~~~markdown',x.draft,'~~~','')
 }
 if(items.length>30)lines.push('其余候选可用 `--list` 查看。','')
 return lines
}
