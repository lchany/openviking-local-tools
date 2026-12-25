import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import os from 'node:os'
import {settings} from './filters.mjs'
const d=path.join(os.homedir(),'.dsh/profiles/desktop/node_modules/@openviking/dsh-memory-plugin')
const {compileInputFilters,applyInputFilters}=await import(pathToFileURL(path.join(d,'shared/input-filters.mjs')))
const {resolveConfig}=await import(pathToFileURL(path.join(d,'config.mjs')))
const base=resolveConfig()
const next=settings(base)
const a=compileInputFilters(next.captureFilters)
const check=(value,role='user')=>applyInputFilters(value,a.rules,{role})
test('all DSH expressions compile',()=>{assert.deepEqual(a.errors,[]);assert.deepEqual(compileInputFilters(next.recallQueryFilters).errors,[])})
test('retain user authorizations and corrections',()=>{for(const s of ['确认','继续','好的','谢谢，改成新版本','同意','记住这个规则'])assert.equal(check(s).dropped,false)})
test('ignore only standalone chatter',()=>{assert.equal(check('谢谢！').dropped,true);assert.equal(check('收到','assistant').dropped,true)})
test('mask credentials in text',()=>{for(const s of ['Bearer abcdefg1234567','api_key="abcdefg1234567"','密码：abcdefg1234567','sk-abcdefg1234567'])assert.ok(!check(s).text.includes('abcdefg1234567'))})
test('idempotent, preserving thresholds and existing filters',()=>{assert.deepEqual(settings(next),next);assert.equal(next.scoreThreshold,base.scoreThreshold);assert.ok(base.recallQueryFilters.every(x=>next.recallQueryFilters.includes(x)))})
test('tool output cap',()=>assert.ok(next.captureToolMaxChars<=4000))
const {buildCaptureMessage}=await import(pathToFileURL(path.join(d,'shared/capture-utils.mjs')))
test('installed DSH capture pipeline retains approvals and filters acknowledgments',()=>{
 assert.equal(buildCaptureMessage({content:'谢谢！'},'user',base),null)
 assert.equal(buildCaptureMessage({content:'同意'},'user',base).parts[0].text,'同意')
})
test('installed DSH capture caps real tool parts and redacts tokens',()=>{
 const p=buildCaptureMessage({content:[{type:'tool_result',tool_use_id:'a',name:'demo',content:'Bearer abcdefg1234567 '+'x'.repeat(8300)}]},'assistant',base)
 const s=p.parts[0].tool_output
 assert.equal(typeof s,'string');assert.ok(s.includes('REDACTED'));assert.ok(s.includes('truncated'));assert.ok(s.length<=4000)
})
