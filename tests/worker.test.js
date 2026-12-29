import test from 'node:test';
import assert from 'node:assert/strict';
let value,legacyValue, handler, registrations=[],alarms=new Map(),requested=[];
const event=()=>({addListener:()=>{}});
globalThis.chrome={
 storage:{local:{get:async k=>({[k]:legacyValue&&structuredClone(legacyValue)}),remove:async()=>{legacyValue=undefined;},setAccessLevel:async()=>{}}},
 permissions:{contains:async()=>true,remove:async()=>true},
 scripting:{getRegisteredContentScripts:async()=>registrations,unregisterContentScripts:async()=>{registrations=[];},registerContentScripts:async x=>{registrations=x;}},
 alarms:{clear:async k=>alarms.delete(k),get:async k=>alarms.get(k),create:async(k,x)=>alarms.set(k,x),onAlarm:event()},
 runtime:{getURL:()=> 'chrome-extension://test/',onInstalled:event(),onStartup:event(),onMessage:{addListener:fn=>{handler=fn;}},openOptionsPage:async()=>{}},
 action:{onClicked:event()}
};
// The real IndexedDB transaction/migration is exercised in the browser test.
globalThis.indexedDB={open(){
 const req={};queueMicrotask(()=>{req.result={createObjectStore(){},transaction(){
  const tx={objectStore(){return {
    get(){return job(()=>structuredClone(value));},
    put(v){return job(()=>{value=structuredClone(v);});}
  };}};
  function job(fn){const r={};queueMicrotask(()=>{r.result=fn();r.onsuccess?.();tx.oncomplete?.();});return r;}
  return tx;
 }};req.onupgradeneeded?.();req.onsuccess?.();});return req;
}};
await import('../extension/worker.js');
const opts={url:'chrome-extension://test/settings.html'},valid={url:'https://example.invalid/admin/objednavky-detail/?id=3'};
const send=(msg,sender=opts)=>new Promise(resolve=>handler(msg,sender,resolve));
const now=new Date().toISOString();
const header='id,code,date,statusName,email,phone,billFullName\n';
const data=header+[
  '1,T1,'+now+',Nevyzvednuto,a@example.invalid,123000001,Testovací Osoba A',
  '2,T2,'+now+',Nevyzvednuto,a@example.invalid,123000001,Testovací Osoba A',
  '3,T3,'+now+',Nova,a@example.invalid,123000001,Testovací Osoba A'
].join('\n');
test('worker: local import, authorization, exact result, reset and sync failure retains cursor',async()=>{
  let r=await send({type:'configure',config:{adminOrigin:'https://example.invalid',exportUrl:'',rules:{uncollected:['Nevyzvednuto']}}});
  assert.equal(r.ok,true);
  assert.equal(registrations.length,1);assert.equal(registrations[0].matches[0],'https://example.invalid/admin/*');
  assert.equal((await send({type:'import',csv:data})).count,3);
  assert.equal((await send({type:'order',id:'3'},valid)).assessment.level,'high');
  // An absent mapping must not fabricate non-collection or a strong risk result.
  assert.ok((await send({type:'configure',config:{adminOrigin:'https://example.invalid',exportUrl:'',rules:{uncollected:[]}}})).ok);
  const unmapped=await send({type:'batch',items:[{id:'3',key:'id:3'}]},valid);
  assert.equal(unmapped.info.rulesConfigured,false);
  assert.equal(unmapped.result['id:3'].level,'clear');
  assert.equal(unmapped.result['id:3'].strong,0);
  assert.equal(unmapped.result['id:3'].sufficient,true);
  assert.equal((await send({type:'order',id:'3'},{url:'https://other.example.invalid/admin/'})).error,'Nepřipojený e-shop.');
  assert.equal((await send({type:'config'},valid)).error,'Neznámá operace.');
  assert.ok((await send({type:'configure',config:{adminOrigin:'https://other.example.invalid'}})).error);
  globalThis.fetch=async (url,opts)=>{
    requested.push({url,opts});return new Response(data,{status:200});
  };
  r=await send({type:'configure',config:{adminOrigin:'https://example.invalid',exportUrl:'https://example.invalid/action/export?hash=TEST',rules:{uncollected:['Nevyzvednuto']}}});
  assert.ok(r.ok);
  r=await send({type:'sync'});assert.equal(r.ok,true);assert.ok(value.cursor);
  const old=value.cursor;assert.equal(requested[0].opts.credentials,'omit');
  assert.equal(new URL(requested[0].url).searchParams.get('hash'),'TEST');
  globalThis.fetch=async()=>new Response('<html>Forbidden</html>',{status:200});
  r=await send({type:'sync'});assert.equal(r.ok,false);assert.equal(value.cursor,old);assert.equal(value.orders.length,3);
  r=await send({type:'reset'});assert.ok(r.ok);assert.equal(value.orders.length,0);assert.equal(value.config,null);assert.equal(alarms.size,0);
});
