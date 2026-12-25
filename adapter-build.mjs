import fs from 'node:fs'
import {upgrade} from './adapter-v2.mjs'
import os from 'node:os'
import path from 'node:path'
import {hash} from './policy.mjs'
const d=path.join(os.homedir(),'.dsh/plugins/ov-gateway-adapter/shared')
const src=file=>path.join(os.homedir(),'.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin/shared',file)
const load=file=>fs.readFileSync(src(file),'utf8')
const read=load('agent-hook-runtime.mjs')
if(hash(read)!=='42f93759243bf12886aad02488a2a91054116a22d2603c286742e6d4134d3c04')throw Error('Review upstream version first')
const hook=`
import { pathToFileURL as gatewayURL } from "node:url";
import { homedir as gatewayHome } from "node:os";
import { join as gatewayJoin } from "node:path";
const loadGateway = () => import(gatewayURL(gatewayJoin(gatewayHome(), ".openviking", "gateway", "gateway.mjs")).href);
`
const start=read.indexOf('  const details = await buildRecallBlockDetailed(fetchJSON, cfg, query, {')
const end=read.indexOf('\n}',start)
if(start<0||end<0)throw Error('Unexpected recall flow')
const code=read.slice(0,start)+`  // Keep the native scoped search, but render exclusively from screened entries.
  const {fetchAssembledContext}=await import('./recall-core.mjs');
  const gateway=await loadGateway();
  const opts={actorPeerId:peer.peerId,sessionId:options.sessionId||"",excludeUris:cfg.recallExcludeUris,log};
  const remote=await fetchAssembledContext(fetchJSON,{...cfg,recallRewrite:"off"},query,opts);
  if(!remote||remote.error)return {block:"",stage:"unavailable"};
  const governed=await gateway.governEntries(remote.entries,{
    prompt,cwd,budget:cfg.recallMaxTokens,
    structured:!options.strictPeerScope&&cfg.recallPeerScope!=="actor"&&gateway.sameConnection(cfg),
    read:async uri=>{
      const r=await fetchJSON("/api/v1/content/read?uri="+encodeURIComponent(uri),{},{actorPeerId:peer.peerId});
      if(!r.ok)throw Error("read unavailable");
      return r.result;
    }
  });
  return {block:governed.rendered?"<openviking-context>\\n"+governed.rendered+"\\n</openviking-context>":"",
    contentCount:governed.entries.length,hintCount:0,budgetUsed:governed.stats.used_tokens,stage:"governed"};`+read.slice(end)+hook
const capture=load('flow/capture.mjs')
const line='const messages = turnMessages(decoded, cfg).slice(0, decoded.turns.length - held);'
if(!capture.includes(line))throw Error('Check capture integration')
fs.writeFileSync(path.join(d,'flow/capture.mjs'),upgrade('shared/flow/capture.mjs',capture.replace(line,'const {prepareCapture}=await loadGateway();\n  '+line.slice(0,-1)+'.map(prepareCapture);')+hook))
fs.writeFileSync(path.join(d,'agent-hook-runtime.mjs'),upgrade('shared/agent-hook-runtime.mjs',code))
const prompt=load('flow/prompt.mjs')
fs.writeFileSync(path.join(d,'flow/prompt.mjs'),upgrade('shared/flow/prompt.mjs',prompt.replace('if (state.promptHash === promptHash && state.recallBlock) return state.recallBlock;','// Fetch fresh effective state for each new event.')))
