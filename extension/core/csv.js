import {normalizeOrder} from './match.js';
function split(s,delim){
  const rows=[];let row=[],field='',q=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(q){if(c==='"'&&s[i+1]==='"'){field+='"';i++;}else if(c==='"')q=false;else field+=c;}
    else if(c==='"'&&field==='')q=true;
    else if(c===delim){row.push(field);field='';}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field='';}
    else field+=c;
  }
  if(q)throw Error('Neukončené uvozovky v CSV.');
  row.push(field);if(row.some(v=>v.trim()))rows.push(row);
  return rows;
}
const key=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={
  id:['id','orderId','ID objednávky'],code:['code','orderCode','Číslo objednávky','Kód objednávky'],date:['date','creationTime','createdAt','Datum objednávky'],
  status:['statusName','status','Stav objednávky'],payment:['paymentMethod','paymentMethodName','paymentName','Platba','Způsob platby'],
  name:['deliveryFullName','shipFullName','billFullName','fullName','Jméno a příjmení'],email:['email','customerEmail','E-mail'],phone:['phone','customerPhone','Telefon'],
  billingStreet:['billStreet','billingStreet'],billingHouse:['billHouseNumber','billingHouseNumber'],billingCity:['billCity','billingCity'],billingZip:['billZip','billingZip'],billingCountry:['billCountryCode','billCountry','billingCountry'],
  shippingStreet:['deliveryStreet','shipStreet','shippingStreet'],shippingHouse:['deliveryHouseNumber','shipHouseNumber'],shippingCity:['deliveryCity','shipCity','shippingCity'],shippingZip:['deliveryZip','shipZip','shippingZip'],shippingCountry:['deliveryCountryCode','deliveryCountry','shippingCountry']
};
export function parseExport(csv){
  const s=csv.replace(/^\uFEFF/,'').trim();
  if(!s||/^\s*</.test(s))throw Error('Očekáván CSV export objednávek, nikoli HTML/XML.');
  const first=s.split(/\r?\n/,1)[0];
  const delimiter=[';',',','\t'].map(d=>[d,split(first,d)[0]?.length||0]).sort((a,b)=>b[1]-a[1])[0][0];
  const rows=split(s,delimiter), header=rows.shift().map(key);
  const fields={};for(const [name,names] of Object.entries(aliases))fields[name]=names.map(key).map(n=>header.indexOf(n)).find(n=>n>=0)??-1;
  if((fields.id<0&&fields.code<0)||fields.status<0||fields.date<0||
    (fields.email<0&&fields.phone<0&&fields.billingStreet<0&&fields.shippingStreet<0))throw Error('Chybí povinné sloupce (ID/kód, datum, stav a kontaktní údaj). Zkontrolujte šablonu CSV.');
  const orders=[];
  for(const row of rows){
    if(row.length!==header.length)throw Error('Nesouhlasí počet sloupců v CSV.');
    const get=n=>fields[n]>=0?row[fields[n]]:'';
    const a=prefix=>({street:get(prefix+'Street'),house:get(prefix+'House'),city:get(prefix+'City'),zip:get(prefix+'Zip'),country:get(prefix+'Country')});
    // If both delivery and billing names exist and delivery is empty, prefer billing.
    const name=get('name')||row[header.indexOf('billfullname')]||'';
    const order=normalizeOrder({id:get('id'),code:get('code'),date:get('date'),status:get('status'),payment:get('payment'),name,email:get('email'),phone:get('phone'),billing:a('billing'),shipping:a('shipping')});
    if(!(order.id||order.code)||!order.status||order.at===null)throw Error('Neplatné ID, datum nebo stav objednávky.');
    orders.push(order);
  }
  return orders;
}
export function mergeOrders(existing,updates,cutoff){
  const map=new Map(), codes=new Map();
  for(let o of [...existing,...updates]){
    let k=o.id?'id:'+o.id:'code:'+o.code;
    const oldKey=o.code?codes.get(o.code):null;
    if(oldKey&&oldKey!==k){
      if(!o.id&&oldKey.startsWith('id:')){o={...o,id:oldKey.slice(3)};k=oldKey;}
      else map.delete(oldKey);
    }
    const previous=map.get(k);
    if(previous?.code&&previous.code!==o.code)codes.delete(previous.code);
    if(o.code)codes.set(o.code,k);
    map.set(k,o);
  }
  return [...map.values()].filter(o=>o.at>=cutoff);
}
