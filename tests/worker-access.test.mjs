import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';
const src = await readFile(new URL('../services/sozluk-okuru-api/worker.js', import.meta.url), 'utf8');
function load(){const c=vm.createContext({URL,URLSearchParams,Request,Response,crypto,TextEncoder,btoa,fetch:async()=>new Response(JSON.stringify({Success:true,Data:{x:1}}),{status:200})});
vm.runInContext(src.replace('export default {','globalThis.worker = {'),c);
vm.runInContext('authCache = { token: "t", secret: "t", expires: Date.now() + 3600000 };',c);return c;}
const SITE='https://mglabs.investilogiusa.com';
const req=(path,origin)=>new Request('https://x.workers.dev'+path,{headers:origin?{Origin:origin}:{}});
test('no origin is refused', async()=>{const r=await load().worker.fetch(req('/v1/entry?id=5'),{});assert.equal(r.status,403);});
test('foreign origin is refused', async()=>{const r=await load().worker.fetch(req('/v1/entry?id=5','https://evil.example'),{});assert.equal(r.status,403);});
test('site origin is served', async()=>{const r=await load().worker.fetch(req('/v1/entry?id=5',SITE),{});assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),SITE);});
test('health stays open', async()=>{const r=await load().worker.fetch(req('/v1/health'),{});assert.equal(r.status,200);});
test('rate limit returns 429', async()=>{const env={RATE_LIMITER:{limit:async()=>({success:false})}};const r=await load().worker.fetch(req('/v1/entry?id=5',SITE),env);assert.equal(r.status,429);});
test('preflight from site works', async()=>{const r=await load().worker.fetch(new Request('https://x.workers.dev/v1/feed',{method:'OPTIONS',headers:{Origin:SITE}}),{});assert.equal(r.status,204);});
