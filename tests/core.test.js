import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOrder,normalizeAddress,phone,assess,similarity,makeIndex,parseDate} from '../extension/core/match.js';
import {parseExport,mergeOrders} from '../extension/core/csv.js';
import {exportSince,httpsUrl} from '../extension/core/sync.js';
const at=Date.UTC(2026,11,29);
const addr={street:'Ukázková A 12/4',city:'Demo Obec A',zip:'000 00',country:'CZ'};
const order=(id,fields={})=>normalizeOrder({id,code:'T'+id,date:new Date(at-1000).toISOString(),name:'Testovací Osoba A',email:'jan@example.invalid',phone:'+420123000001',status:'Nevyzvednuto',shipping:addr,...fields});
const rules={uncollected:['Nevyzvednuto'],cancelled:['Storno'],successful:['Doručeno']};
test('Czech accents, ZIP, house and phone',()=>{
 assert.deepEqual(normalizeAddress(addr),{street:'ukazkova a',number:'12/4',city:'demo obec a',zip:'00000',country:'cz'});
 assert.equal(phone('00420 123 000 001'),phone('123000001'));
 assert.notEqual(phone('123000001','sk'),phone('123000001','cz'));
});
test('same email across new data is strong',()=>{
 const a=order('1'),b=order('2',{name:'Testovací Osoba B',phone:'+420123000099',shipping:{street:'Ukázková B 2',city:'Demo Obec B'}});
 assert.equal(similarity(a,b).confidence,'strong');assert.equal(assess(a,[b],rules).level,'review');
});
test('house number changed with same name is only possible',()=>{
 const a=order('1',{email:'',phone:''}),b=order('2',{email:'',phone:'',shipping:{...addr,street:'Ukázková A 13/4'}});
 const r=similarity(a,b);assert.equal(r.confidence,'possible');assert.ok(r.reasons.includes('Stejná ulice a obec'));
 assert.equal(assess(a,[b,b],rules).level,'review');
});
test('neighbours and different names with different houses do not match',()=>{
 const a=order('1',{email:'',phone:''}),b=order('2',{name:'Jiný člověk',email:'',phone:'',shipping:{...addr,street:'Ukázková A 99'}});
 assert.equal(similarity(a,b).confidence,'none');
});
test('same name alone is weak, not high',()=>{
 const a=order('1',{email:'',phone:''}),b=order('2',{email:'',phone:'',shipping:{street:'Ukázková B 2',city:'Demo Obec B'}});
 assert.equal(similarity(a,b).confidence,'weak');assert.equal(assess(a,[b],rules).level,'review');
});
test('two actual prior uncollected strong matches => high; self excluded',()=>{
 const a=order('1'),b=order('2'),c=order('3');
 assert.equal(assess(a,[a,b,c],rules).level,'high');assert.equal(assess(a,[a,b,c],rules).strong,2);assert.equal(assess(a,[b,b],rules).strong,1);
});
test('cancellation alone never high; successful deliveries tracked',()=>{
 const a=order('1'),b=order('2',{status:'Storno'}),c=order('3',{status:'Doručeno'});
 const r=assess(a,[b,c],rules);assert.equal(r.level,'review');assert.equal(r.strong,0);assert.equal(r.successful,1);
});
test('unknown outcome cannot be counted as uncollected',()=>{
 const a=order('1'),b=order('2',{status:'Vráceno'});assert.equal(assess(a,[b],rules).strong,0);
});
test('future order excluded',()=>assert.equal(assess(order('1'),[order('2',{date:new Date(at+1000).toISOString()})],rules).count,0));
test('index agrees with matching rules',()=>{
 const a=order('1'),b=order('2',{email:'',phone:'',shipping:{...addr,street:'Ukázková A 19'}}),c=order('3',{email:'no@example.invalid',name:'Other',phone:'',shipping:{street:'Ukázková B 1',city:'Demo Obec B'}});
 assert.deepEqual(assess(a,makeIndex([b,c]).query(a),rules),assess(a,[b,c],rules));
});
test('quoted, semicolon-separated Czech CSV, duplicated items',()=>{
 const csv='\uFEFFid;code;date;statusName;email;phone;billFullName;billStreet;billCity;billZip\r\n1;A1;29.12.2026 10:00;Storno;test@example.invalid;123000001;"Testovací; Osoba A";Ukázková A 17;Demo Obec A;000 00\r\n';
 let r=parseExport(csv);assert.equal(r.length,1);assert.equal(r[0].name,'testovaci; osoba a');
 assert.equal(mergeOrders(r,r,0).length,1);
});
test('comma CSV and multiline quoted values',()=>{
 const csv='code,date,status,email,fullName\nA2,2026-12-29,Doručeno,user@example.invalid,"Testovací\nOsoba B"';
 assert.equal(parseExport(csv)[0].name,'testovaci osoba b');
});
test('malformed export never accepted',()=>{
 for(const csv of ['<html>Login</html>','code,status\nA1,Storno','code,date,status,email\nA1,bad,Storno,bad@example.invalid','code,date,status,email\nA1,2026-12-29,Storno,"x'])
   assert.throws(()=>parseExport(csv));
});
test('new status replaces old and expired orders removed',()=>{
 const old=order('1',{date:'2025-01-01'}),current=order('2'),updated=order('2',{status:'Doručeno'});
 const result=mergeOrders([old,current],[updated],at-864e5);
 assert.equal(result.length,1);assert.equal(result[0].status,'Doručeno');
});
test('valid empty incremental export accepted',()=>assert.deepEqual(parseExport('code,date,status,email\n'),[]));
test('permanent URL keeps secret and changes only cursor',()=>{
 const url=new URL(exportSince('https://example.invalid/export?hash=TEST&updateTimeFrom=old',at));
 assert.equal(url.searchParams.get('hash'),'TEST');assert.equal(url.searchParams.get('updateTimeFrom'),'2026-12-29 01:00:00');
 for(const v of ['http://example.invalid','https://user:pass@example.invalid','https://example.invalid/#hash'])assert.throws(()=>httpsUrl(v));
});
