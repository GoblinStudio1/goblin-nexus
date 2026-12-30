import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { getConfig } from '../src/config.js';
import { classify, replyFor } from '../src/bot.js';
import { MemoryControl, extractMessages, verifySignature, createSender, createAI } from '../src/whatsapp.js';
import { createServer } from '../src/server.js';

const config = getConfig({NEXUS_MODE:'live',WHATSAPP_VERIFY_TOKEN:'test-verify',WHATSAPP_APP_SECRET:'test-secret',WHATSAPP_ACCESS_TOKEN:'fake',WHATSAPP_PHONE_NUMBER_ID:'1234567890',WHATSAPP_GRAPH_VERSION:'v99.0'});
const timestamp = 1798660000;
const now = () => timestamp*1000;
function payload(id='test-id', overrides={}) {
  return { object:'whatsapp_business_account', entry:[{ changes:[{field:'messages',value:{metadata:{phone_number_id:config.phoneNumberId},messages:[{id,from:'255000000001',type:'text',text:{body:'.ping'},timestamp:String(timestamp),...overrides}]}}]}]};
}
function sign(raw) { return 'sha256='+createHmac('sha256',config.appSecret).update(raw).digest('hex'); }
async function withServer(cfg, options, fn) {
  const s = createServer(cfg,options);
  s.listen(0,'127.0.0.1'); await once(s,'listening');
  try { await fn('http://127.0.0.1:'+s.address().port); } finally { await new Promise(resolve=>s.close(resolve)); }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
const post = (base, data, signature) => fetch(base+'/webhook',{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':signature??sign(data)},body:data});

test('demo default and no credentials required',()=>{assert.equal(getConfig({}).mode,'demo');assert.equal(getConfig({NEXUS_AI_ENABLED:'1'}).aiEnabled,false);});
test('live mode fails closed and validates version',()=>{assert.throws(()=>getConfig({NEXUS_MODE:'live'}),/Missing/);assert.throws(()=>getConfig({PORT:'0'}),/Invalid/);});
test('menu bilingual and known command routing', async()=>{assert.match(await replyFor('.menu'),/GOBLIN NEXUS/);assert.match(await replyFor('Habari'),/Commands/);assert.match(await replyFor('.PING'),/Pong/);});
test('unknown and malformed input handled without executing it',async()=>{assert.equal(classify('.constructor').name,'constructor');assert.match(await replyFor('.constructor'),/not found/);assert.equal(await replyFor(''),null);assert.match(await replyFor('random'),/menu/);});
test('AI disabled by default; explicit confirmation required',async()=>{assert.match(await replyFor('.ai hello'),/not connected/);let calls=0;const ctx={aiEnabled:true, askAI:async()=>{calls++; return 'Hi';}};assert.match(await replyFor('.ai hi',ctx),/confirm/);assert.equal(calls,0);assert.match(await replyFor('.ai confirm general question',ctx),/AI-generated/);assert.equal(calls,1);});
test('AI refuses obvious private data',async()=>{const ctx={aiEnabled:true,askAI:async()=>{throw Error('must not call');}};assert.match(await replyFor('.ai confirm user@example.com',ctx),/without private/);assert.match(await replyFor('.ai confirm my PIN',ctx),/without private/);assert.match(await replyFor('.ai confirm 255777444111',ctx),/without private/);});
test('AI provider request is server-side, explicit, and does not include sender identity', async()=>{const cfg={...config,aiEnabled:true,aiKey:'fake-ai',aiModel:'test-model'};let sent;const ai=createAI(cfg,async(url,options)=>{sent=JSON.parse(options.body);assert.equal(url,'https://api.openai.com/v1/responses');return new Response(JSON.stringify({output:[{content:[{type:'output_text',text:'Hello'}]}]}),{status:200});});assert.equal(await ai('general question'),'Hello');assert.equal(sent.store,false);assert.equal(sent.input,'general question');assert.equal('sender' in sent,false);});
test('signature checks raw bytes and rejects malformed or tampered HMAC',()=>{const raw=Buffer.from('{"x":1}');const valid=sign(raw);assert.equal(verifySignature(raw,valid,config.appSecret),true);assert.equal(verifySignature(Buffer.from('{"x":2}'),valid,config.appSecret),false);assert.equal(verifySignature(raw,'sha256=xyz',config.appSecret),false);});
test('event extraction ignores statuses, media and wrong phone ID',()=>{assert.equal(extractMessages(payload(),config.phoneNumberId).length,1);assert.deepEqual(extractMessages(payload('x',{type:'image'}),config.phoneNumberId),[]);assert.deepEqual(extractMessages(payload(),'wrong'),[]);assert.deepEqual(extractMessages({object:'other'},config.phoneNumberId),[]);});
test('dedup and rate controls cap storage; sender is hashed',()=>{let ts=0;const c=new MemoryControl({now:()=>ts,perMinute:2,ttlMs:300000,privacyKey:'secret'});assert.equal(c.claim('a','255111111111'),'accepted');assert.equal(c.claim('a','255111111111'),'duplicate');assert.equal(c.claim('b','255111111111'),'accepted');assert.equal(c.claim('c','255111111111'),'rate-limited');assert.equal(c.rate.has('255111111111'),false);ts=60001;assert.equal(c.claim('d','255111111111'),'accepted');});
test('capacity drops new work without removing existing dedup IDs',()=>{const c=new MemoryControl({cap:1});assert.equal(c.claim('a','1'),'accepted');assert.equal(c.claim('b','2'),'capacity');assert.equal(c.claim('a','1'),'duplicate');});
test('sender uses only official Graph endpoint and disables demo outbound',async()=>{let request;const sender=createSender(config,async(url,opts)=>{request={url,opts};return new Response(JSON.stringify({messages:[{id:'accepted'}]}));});assert.equal(await sender('255000000001','hello'),true);assert.match(request.url,/^https:\/\/graph\.facebook\.com\/v99\.0\//);const body=JSON.parse(request.opts.body);assert.equal(body.to,'255000000001');assert.equal(body.type,'text');await assert.rejects(createSender(getConfig({}))('255000000001','hello'),/disabled/);});
test('sender does not treat provider rejection or missing acknowledgement as success',async()=>{await assert.rejects(createSender(config,async()=>new Response('{}',{status:429}))('255000000001','hello'),/rejected/);await assert.rejects(createSender(config,async()=>new Response('{}'))('255000000001','hello'),/acknowledge/);});
test('demo health, HTML and simulated reply (no provider calls)', async()=>{await withServer(getConfig({}),{sender:()=>{throw Error('must not call');}},async base=>{const h=await(await fetch(base+'/api/health')).json();assert.equal(h.providerConfigured,false);assert.equal(h.mode,'demo');const html=await(await fetch(base)).text();assert.match(html,/Nexus sandbox/);const r=await fetch(base+'/api/demo/reply',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'.menu'})});assert.equal(r.status,200);assert.match((await r.json()).reply,/GOBLIN NEXUS/);assert.equal((await fetch(base+'/webhook')).status,404);});});
test('live webhook verification requires exact token',async()=>{await withServer(config,{},async base=>{const r=await fetch(base+'/webhook?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=123');assert.equal(r.status,200);assert.equal(await r.text(),'123');assert.equal((await fetch(base+'/webhook?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=123')).status,403);assert.equal((await fetch(base+'/api/demo/reply',{method:'POST'})).status,404);});});
test('live signed webhook replies once to exact inbound sender; duplicate and unsigned blocked',async()=>{const delivered=[];await withServer(config,{now,sender:async(to,reply)=>{delivered.push({to,reply});}},async base=>{const raw=JSON.stringify(payload());assert.equal((await post(base,raw,'sha256='+ '0'.repeat(64))).status,401);assert.equal((await post(base,raw)).status,200);assert.equal((await post(base,raw)).status,200);await sleep(60);assert.equal(delivered.length,1);assert.equal(delivered[0].to,'255000000001');assert.match(delivered[0].reply,/Pong/);});});
test('stale event, wrong phone event, status update and image never reply',async()=>{let c=0;await withServer(config,{now,sender:async()=>{c++;}},async base=>{const wrong=payload('wrong');wrong.entry[0].changes[0].value.metadata.phone_number_id='55555';for(const p of [payload('old',{timestamp:String(timestamp-86400)}),wrong,payload('img',{type:'image'}),{object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{statuses:[{id:'st'}]}}]}]}]){assert.equal((await post(base,JSON.stringify(p))).status,200);}await sleep(60);assert.equal(c,0);});});
test('bad JSON and unsupported content type fail without exposing data',async()=>{await withServer(config,{},async base=>{assert.equal((await post(base,'{bad')).status,400);assert.equal((await fetch(base+'/webhook',{method:'POST',body:'bad'})).status,415);});});
test('global reply concurrency stays bounded across signed webhook requests',async()=>{
  let active=0, peak=0, delivered=0;
  await withServer(config,{now,sender:async()=>{active++;peak=Math.max(peak,active);await sleep(15);active--;delivered++;}},async base=>{
    const batch=payload('initial');
    batch.entry[0].changes[0].value.messages=Array.from({length:12},(_,i)=>({
      id:'concurrency-'+i,from:'2550000000'+String(i).padStart(2,'0'),type:'text',text:{body:'.ping'},timestamp:String(timestamp)
    }));
    assert.equal((await post(base,JSON.stringify(batch))).status,200);
    for(let i=0;i<30&&delivered<12;i++)await sleep(10);
    assert.equal(delivered,12);
    assert.ok(peak<=4);
  });
});
