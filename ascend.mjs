// All queries here are built from public titles and a fixed technical vocabulary.
import path from 'node:path'
export const roots={
 'huawei-ascend':'viking://~/resources/docs/public/huawei-ascend',
 'ascend-kernels':'viking://~/resources/repos/public/huawei-ascend/operators/04-kernels'
}
const tags=[
 [/torch[ _-]?npu/i,'TorchNPU'],[/\bCANN\b/i,'CANN'],[/Ascend\s*C\b/i,'Ascend C'],
 [/\bATC\b/i,'ATC'],[/AscendCL/i,'AscendCL'],[/DVPP/i,'DVPP'],[/HCCL/i,'HCCL'],
 [/msProbe/i,'msProbe'],[/msProf/i,'msProf'],[/msMemScope/i,'msMemScope'],[/MindIE/i,'MindIE'],[/MindSpeed/i,'MindSpeed'],
 [/vllm[-_ ]ascend|Qwen3-Dense/i,'Qwen3-Dense vLLM'],[/AscendHub/i,'AscendHub'],
 [/msOpProf/i,'msOpProf'],[/msSanitizer/i,'msSanitizer'],[/fusion_switch_file/i,'fusion_switch_file'],
 [/Ascend\s*EP/i,'Ascend EP'],[/PyTorch\s*2\.14\.0/i,'PyTorch 2.14.0'],[/昇腾|Ascend\b/i,'Ascend']
]
const terms=['安装','容器镜像','环境变量','版本配套','版本说明','日志','集合通信','内存管理','分布式训练','环境准备','学习向导','故障处理','性能','导读','迁移','精度','模型训练','训练','推理','模型','算子开发','算子清单','原生API','原生 API','图片处理','快速入门','定位','优化','融合','调试','适配','NPU','PyTorch','TensorFlow','GPU','VPC','Toolkit','export','API','Tiling','DoubleBuffer','Matmul','FlashAttention','op_kernel','op_host','Profiler','仿真']
const kernelNames=['AddRmsNorm','MatMulV3','BatchMatMulV3','SoftmaxV2','LayerNorm','SwiGLU','Conv2DV2','GELU','FlashAttentionScore','AllGatherMatmul','RotaryPositionEmbedding','npu_rotary_mul','ReduceSum','CATLASS','optimized_matmul']
const localRoot=path.resolve(process.env.OV_WORKSPACE||path.join(import.meta.dirname,'..'),'Ascend-Documents')
export function ascendRoute({prompt,cwd},catalogs){
 const library='huawei-ascend'
 const groups=catalogs[library]?.groups
 if(!groups)return
 const rel=cwd?path.relative(localRoot,cwd):'..'
 const local=!rel.startsWith('..')&&!path.isAbsolute(rel)
 const p=prompt.toLowerCase()
 const labels=tags.filter(([re])=>re.test(prompt)).map(x=>x[1])
 const kernel=kernelNames.filter(k=>new RegExp('\\b'+k+'\\b','i').test(prompt))
 const known=groups.find(g=>g.query&&p.includes(g.query.toLowerCase()))||
  groups.find(g=>g.query&&p.includes(g.title.toLowerCase()))
 const operator=[
  [/msopprof|算子性能|pytorch profiler|npu 性能比对/i,'01-profiling','算子性能定位'],
  [/融合算子|通算融合|fusion_switch_file|FusionGraphPass/i,'03-fusion','融合算子'],
  [/mssanitizer|自定义算子适配|算子功能调试/i,'05-debugging','算子功能调试'],
  [/doublebuffer|核间负载均衡|ai core 算子|matmul 性能优化|flashattention 调优|Ascend\s*C.*(?:优化|开发|Tiling)/i,'02-ascendc','Ascend C']
 ].find(([re])=>re.test(prompt))
 const source=kernel.length&&(local||labels.length||/op_kernel|op_host|catlass|npu_rotary_mul|昇腾|NPU|算子源码/i.test(prompt))
 if(!local&&!known&&!labels.length&&!source&&!operator&&!/模型迁移 NPU|NPU.*PyTorch|PyTorch.*NPU|大模型(?:训练|推理)精度/i.test(prompt))return
 const words=terms.filter(t=>p.includes(t.toLowerCase()))
 const query=[...new Set([known?.query,...labels,...kernel,operator?.[2],...words].filter(Boolean))].join(' ').slice(0,170)
 if(!query)return
 let dir=known?.dir||(operator?'operators/'+operator[1]:'')
 if(!dir&&!source){
  const family=/torch[ _-]?npu/i.test(prompt)?'torch-npu':/\bCANN\b/i.test(prompt)?'cann':''
  const detail=/环境变量/.test(prompt)?(family==='cann'?'env-vars-intro':'environment-variables'):/版本|配套/.test(prompt)?'release-notes':/安装/.test(prompt)?'installation':''
  if(family&&detail)dir=groups.find(g=>g.dir.startsWith(family+'/')&&g.dir.endsWith('/'+detail))?.dir||''
 }
 const component=/\b(cann|torch[_ -]?npu|mindstudio|mindie|mindspeed)\s*(?:版本)?\s*[:=：]?\s*v?(\d+(?:\.\d+){1,3}(?:[-_](?:beta|rc|alpha)[.\d]*)?)/ig
 const dirs=new Set()
 for(const [,name,v] of prompt.matchAll(component)){
  const folder=name.toLowerCase().replace(/^torch[_ -]?npu$/,'torch-npu')+'/'+v.toLowerCase()
  if(!groups.some(g=>g.dir.startsWith(folder+'/')))return {library,note:'未收录指定组件版本，需核对来源',version:folder}
  const detail=/配套|版本说明|兼容/.test(prompt)&&groups.some(g=>g.dir===folder+'/release-notes')?'/release-notes':''
  dirs.add(dir.startsWith(folder+'/')?dir:folder+detail)
 }
 if(dirs.size>2)return {library,note:'请逐项核对多个组件版本'}
 if(dirs.size>1)return {library,dirs:[...dirs],query}
 if(dirs.size)dir=[...dirs][0]
 if(source&&!dir)return {library:'ascend-kernels',query}
 return {library,path:dir,query}
}
