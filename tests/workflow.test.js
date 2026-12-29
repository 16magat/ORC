import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExport,mergeOrders} from '../extension/core/csv.js';
import {normalizeOrder,normalizeIP,noteSignals,assess,makeIndex} from '../extension/core/match.js';
import {historyDays,cutoffFor,syncUrl} from '../extension/core/sync.js';
import {prepareMessage,cleanTemplates,defaultTemplates,reasons} from '../extension/core/messages.js';
import {createStore} from '../extension/core/storage.js';

const header='id;code;date;statusName;remark;shopRemark;cashOnDeliveryFlag;paymentForm;email;phone;customerIpAddress;billFullName;billStreet;billHouseNumber;billCity;billZip;billCountryName;deliveryFullName;deliveryStreet;deliveryHouseNumber;deliveryCity;deliveryZip;deliveryCountryName';
const row='1;T1;2014-12-29;Storno;Vratka;Zákazník zásilku nepřevzal;1;Dobírka;x@example.invalid;123000001;2001:0db8:0:0:0:0:0:1;Testovací Osoba A;Testovací;12;Demo Obec A;00000;Česká republika;;;;;;';
test('unmodified Shoptet CSV headers, optional and additional columns',()=>{
 const o=parseExport(header+';unused\n'+row+';ignored')[0];
 assert.equal(o.payment,'Dobírka');assert.equal(o.cod,true);assert.equal(o.ip,'2001:db8::1');
 assert.equal(o.billing.country,'cz');assert.equal(o.phone,'+420123000001');assert.equal(o.name,'testovaci osoba a');
 assert.deepEqual(o.notes,['return','noncollection']);assert.ok(!JSON.stringify(o).includes('Zákazník'));
 const sparse=parseExport('id,code,date,statusName\n2,T2,2000-01-01,Nova')[0];
 assert.equal(sparse.email,'');assert.equal(sparse.ip,'');assert.equal(sparse.total,null);
});
test('retention presets, full history, >10 years, initial and incremental URLs',()=>{
 const now=Date.UTC(2026,11,29);
 const all=parseExport(header+'\n'+row);
 assert.equal(mergeOrders([],all,cutoffFor(3650,now)).length,0);
 assert.equal(mergeOrders([],all,cutoffFor(null,now)).length,1);
 assert.equal(historyDays('3650'),3650);assert.equal(historyDays('all'),null);assert.equal(historyDays(undefined),180);
 const link='https://example.invalid/export?secret=TEST&updateTimeFrom=old';
 assert.equal(new URL(syncUrl(link,-Infinity,null)).searchParams.has('updateTimeFrom'),false);
 assert.ok(new URL(syncUrl(link,-Infinity,now)).searchParams.has('updateTimeFrom'));
 assert.equal(new URL(syncUrl(link,-Infinity,null)).searchParams.get('secret'),'TEST');
});
test('IP normalization and IP-only adverse history never raises risk',()=>{
 assert.equal(normalizeIP('192.0.2.1'),'192.0.2.1');
 assert.equal(normalizeIP('2001:0DB8:0:0::001'),'2001:db8::1');
 for(const bad of ['300.2.4.1','not-ip','example.invalid','1.2.3','::xyz'])assert.equal(normalizeIP(bad),'');
 const order=(id,ip,extra={})=>normalizeOrder({id,at:1,status:'Nevyzvednuto',ip,...extra});
 const a=order('1','2001:db8::1'),b=order('2','2001:0db8::1'),c=order('3','2001:db8::1');
 const r=assess(a,makeIndex([b,c]).query(a),{uncollected:['Nevyzvednuto']});
 assert.equal(r.count,2);assert.equal(r.level,'clear');assert.equal(r.strong,0);assert.deepEqual(r.matches[0].reasons,['Stejná IP adresa']);
});
test('notes preserve context and never turn generic cancellations into non-collection',()=>{
 assert.deepEqual(noteSignals(['STORNO před odesláním','Vratka po převzetí']),['cancelled','return']);
 assert.deepEqual(noteSignals(['Reklamace – vráceno odesílateli','Nevyzvednuto nebylo']),[]);
 assert.deepEqual(noteSignals(['Zvláštní ruční kontrola'],['RUČNÍ KONTROLA']),['custom']);
 assert.deepEqual(noteSignals(['Storno'],['Storno']),['cancelled']);
 const order=(id,notes,status='Nova')=>normalizeOrder({id,at:1,email:'x@example.invalid',status,notes});
 const a=order('1',[]), b=order('2',['cancelled']), c=order('3',['noncollection']),d=order('4',['noncollection']);
 assert.equal(assess(a,[b],{}).level,'clear');
 assert.equal(assess(a,[c,d],{}).level,'review');assert.equal(assess(a,[c,d],{}).strong,0);
 assert.equal(assess(a,[order('5',['noncollection'],'Doručeno')],{successful:['Doručeno']}).level,'clear');
});
test('50,000 synthetic orders: import, deduplicate, update, indexed lookup',()=>{
 const rows=Array.from({length:50000},(_,i)=>`${i+1},T${i+1},2012-01-01,Nova,u${i+1}@example.invalid`).join('\n');
 const orders=parseExport('id,code,date,statusName,email\n'+rows);
 assert.equal(orders.length,50000);
 const update=parseExport('id,code,date,statusName,email\n50000,T50000,2012-01-01,Doručeno,u50000@example.invalid');
 const combined=mergeOrders(orders,[...update,...update],-Infinity);
 assert.equal(combined.length,50000);assert.equal(combined.at(-1).status,'Doručeno');
 const index=makeIndex(combined);assert.equal(index.query(combined[1234]).length,1);
 assert.equal(mergeOrders(combined,[],cutoffFor(3650,Date.UTC(2026,11,29))).length,0);
});
test('message templates: Czech, SMS, 10% and custom amount, no invented sum',()=>{
 const input={reason:'uncollected',channel:'email',code:'DEMO-123',name:'Test',greeting:'neutral',percent:10,total:1500,currency:'CZK',shop:'Demo'};
 const r=prepareMessage(input,defaultTemplates);
 assert.equal(r.amount,150);assert.match(r.text,/Dobrý den,/);assert.match(r.text,/10 % \(150 Kč\)/);
 assert.match(r.text,/DEMO-123/);assert.match(r.text,/nepřevzatým/);
 const sms=prepareMessage({...input,channel:'sms'},defaultTemplates);assert.ok(sms.text.length<r.text.length);
 assert.equal(prepareMessage({...input,total:'',currency:''}).amount,null);
 assert.ok(!prepareMessage({...input,total:'',currency:''}).text.includes('Kč'));
 assert.equal(prepareMessage({...input,amount:300}).percent,20);
 for(const reason of Object.keys(reasons))assert.ok(prepareMessage({...input,reason,custom:'Prosíme o potvrzení'}).text.length);
 const templates=cleanTemplates({uncollected:{email:'{{greeting}} {{deposit}}'}});
 assert.equal(prepareMessage(input,templates).text,'Dobrý den, 10 % (150 Kč)');
 assert.throws(()=>prepareMessage({...input,amount:2000}));assert.throws(()=>prepareMessage({...input,currency:''}));
});
test('atomic migration preserves legacy data on failure, then restart/reset',async()=>{
 let legacy={config:{historyDays:180},orders:[{id:'1'}],lastSync:123},saved,fail=true;
 const db={read:async()=>structuredClone(saved),write:async data=>{if(fail)throw Error('quota');saved=structuredClone(data);}};
 const old={read:async()=>legacy,remove:async()=>{legacy=null;}};
 const blank=()=>({config:null,orders:[]});const s=createStore(db,old,blank);
 await assert.rejects(s.load());assert.equal(legacy.orders.length,1);assert.equal(saved,undefined);
 fail=false;assert.equal((await s.load()).orders.length,1);assert.equal(legacy,null);
 let s2=createStore(db,old,blank);assert.equal((await s2.load()).lastSync,123);
 fail=true;await assert.rejects(s2.persist(blank()));assert.equal((await s2.load()).orders.length,1);
 fail=false;await s2.persist(blank());assert.equal((await createStore(db,old,blank).load()).orders.length,0);
});
test('contradictory notes and accidental generic status mapping cannot imply non-collection',()=>{
 assert.deepEqual(noteSignals(['Reklamace','Vráceno odesílateli']),[]);
 const order=(id,status,extra={})=>normalizeOrder({id,at:1,status,email:'x@example.invalid',...extra});
 const a=order('1','Nova'),b=order('2','Storno'),c=order('3','Storno');
 const r=assess(a,[b,c],{uncollected:['Storno']});
 assert.equal(r.level,'review');assert.equal(r.strong,0);
 assert.equal(assess(a,[order('4','Vráceno')],{uncollected:['Vráceno']}).strong,0);
 const x=order('5','Nova',{email:'-'}),y=order('6','Nevyzvednuto',{email:'-'});assert.equal(assess(x,[y],{uncollected:['Nevyzvednuto']}).count,0);
 assert.equal(normalizeIP('::ffff:192.0.2.1'),'192.0.2.1');
});
test('partial status export preserves omitted contact data, explicit blanks clear it',()=>{
 const original=parseExport(header+'\n'+row);
 const update=parseExport('id,date,statusName\n1,2014-12-29,Doručeno');
 const [merged]=mergeOrders(original,update,-Infinity);
 assert.equal(merged.code,'T1');assert.equal(merged.email,'x@example.invalid');assert.equal(merged.billing.number,'12');
 assert.equal(merged.status,'Doručeno');assert.deepEqual(merged.notes,['return','noncollection']);
 const [cleared]=mergeOrders([merged],parseExport('id,date,statusName,email\n1,2014-12-29,Doručeno,'),-Infinity);
 assert.equal(cleared.email,'');assert.equal(cleared.phone,'+420123000001');
});
