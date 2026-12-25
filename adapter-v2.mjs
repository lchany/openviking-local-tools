// Changes to the locally maintained 1.0.9-gateway.1 adapter only.
export function upgrade(name,source){
 const replace=(from,to)=>{
  if(source.split(from).length!==2)throw Error('Check DSH adapter version: '+name)
  source=source.replace(from,to)
 }
 if(name==='shared/agent-hook-runtime.mjs'){
  replace('  const gateway=await loadGateway();\n','')
  replace('  const query = recallQuery(cfg, prompt, log);',[
   '  const gateway=await loadGateway();',
   '  if(gateway.noRecall(prompt))return {block:"",stage:"disabled"};',
   '  const query = gateway.redactText(recallQuery(cfg, prompt, log));'
  ].join('\n'))
  replace('  const remote=await fetchAssembledContext(fetchJSON,{...cfg,recallRewrite:"off"},query,opts);\n  if(!remote||remote.error)return {block:"",stage:"unavailable"};\n  const governed=await gateway.governEntries(remote.entries,{',[
   '  const structured=!options.strictPeerScope&&cfg.recallPeerScope!=="actor"&&gateway.sameConnection(cfg);',
   '  let denied=false;',
   '  const request=async (url,init,options)=>{',
   '    const res=await fetchJSON(url,init,{...options,timeoutMs:Math.min(options.timeoutMs||3000,3000)});',
   '    if(res.status>=400&&res.status<500&&res.status!==408)denied=true;',
   '    return res;',
   '  };',
   '  const remote=gateway.noCapture(prompt)?null:await fetchAssembledContext(request,{...cfg,recallRewrite:"off"},query,opts).catch(e=>{',
   '    if(e?.status>=400&&e.status<500)denied=true;',
   '    return null;',
   '  });',
   '  if(denied||remote?.error||(!remote&&!structured))return {block:"",stage:"unavailable"};',
   '  const governed=await gateway.governEntries(remote?.entries||[],{'
  ].join('\n'))
  replace('    structured:!options.strictPeerScope&&cfg.recallPeerScope!=="actor"&&gateway.sameConnection(cfg),','    structured,nativeFailed:!remote,')
  replace('stage:"governed"','stage:remote?"governed":"fallback"')
 }else if(name==='shared/flow/capture.mjs'){
  replace('  const {prepareCapture}=await loadGateway();\n  const messages = turnMessages(decoded, cfg).slice(0, decoded.turns.length - held).map(prepareCapture);',[
   '  const {captureEvent}=await loadGateway();',
   '  const {muted,messages}=captureEvent(state,ctx.payload?.event,decoded.turns,turnMessages(decoded,cfg).slice(0,decoded.turns.length-held));',
   '  if(muted!==!!state.ovCaptureMuted)state={...state,ovCaptureMuted:muted};'
  ].join('\n'))
 }else if(name==='shared/flow/prompt.mjs'){
  replace('  if (!prompt) return {};','  if (!prompt) return {};\n  if ((await loadGateway()).noRecall(prompt)) return {};')
  source+='\nimport {pathToFileURL as gwURL} from "node:url";\nimport {homedir as gwHome} from "node:os";\nimport {join as gwJoin} from "node:path";\nconst loadGateway=()=>import(gwURL(gwJoin(gwHome(),".openviking","gateway","gateway.mjs")).href);\n'
 }else throw Error('Unexpected adapter file')
 return source
}
