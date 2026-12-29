import {normalizeOrder,noteSignals} from './match.js';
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
  status:['statusName','status','Stav objednávky'],payment:['paymentForm','paymentMethod','paymentMethodName','paymentName','Platba','Způsob platby'],
  name:['deliveryFullName','shipFullName','billFullName','fullName','Jméno a příjmení'],email:['email','customerEmail','E-mail'],phone:['phone','customerPhone','Telefon'],
  ip:['customerIpAddress','ipAddress','ip'],cod:['cashOnDeliveryFlag','cashOnDelivery'],remark:['remark','note'],shopRemark:['shopRemark','internalNote'],total:['totalPrice','priceTotal','totalPriceWithVat','totalWithVat'],currency:['currencyCode','currency'],
  billingStreet:['billStreet','billingStreet'],billingHouse:['billHouseNumber','billingHouseNumber'],billingCity:['billCity','billingCity'],billingZip:['billZip','billingZip'],billingCountry:['billCountryCode','billCountryName','billCountry','billingCountry'],
  shippingStreet:['deliveryStreet','shipStreet','shippingStreet'],shippingHouse:['deliveryHouseNumber','shipHouseNumber'],shippingCity:['deliveryCity','shipCity','shippingCity'],shippingZip:['deliveryZip','shipZip','shippingZip'],shippingCountry:['deliveryCountryCode','deliveryCountryName','deliveryCountry','shippingCountry']
};
// Non-enumerable import schema metadata: distinguish omitted columns from explicit blanks.
const supplied=Symbol('suppliedCsvColumns');
export function parseExport(csv,customNotes=[]){
  const s=csv.replace(/^\uFEFF/,'').trim();
  if(!s||/^\s*</.test(s))throw Error('Očekáván CSV export objednávek, nikoli HTML/XML.');
  const first=s.split(/\r?\n/,1)[0];
  const delimiter=[';',',','\t'].map(d=>[d,split(first,d)[0]?.length||0]).sort((a,b)=>b[1]-a[1])[0][0];
  const rows=split(s,delimiter), header=rows.shift().map(key);
  const fields={};for(const [name,names] of Object.entries(aliases))fields[name]=names.map(key).map(n=>header.indexOf(n)).find(n=>n>=0)??-1;
  if((fields.id<0&&fields.code<0)||fields.status<0||fields.date<0)throw Error('Chybí povinné sloupce (ID/kód, datum, stav). Zkontrolujte šablonu CSV.');
  const orders=[],columns=new Set(Object.keys(fields).filter(k=>fields[k]>=0));
  for(const row of rows){
    if(row.length!==header.length)throw Error('Nesouhlasí počet sloupců v CSV.');
    const get=n=>fields[n]>=0?row[fields[n]]:'';
    const a=prefix=>({street:get(prefix+'Street'),house:get(prefix+'House'),city:get(prefix+'City'),zip:get(prefix+'Zip'),country:get(prefix+'Country')});
    // If both delivery and billing names exist and delivery is empty, prefer billing.
    const name=get('name')||row[header.indexOf('billfullname')]||'';
    const order=normalizeOrder({id:get('id'),code:get('code'),date:get('date'),status:get('status'),payment:get('payment'),cod:get('cod'),ip:get('ip'),notes:noteSignals([get('remark'),get('shopRemark')],customNotes),total:get('total'),currency:get('currency').trim().toUpperCase(),name,email:get('email'),phone:get('phone'),billing:a('billing'),shipping:a('shipping')});
    if(!(order.id||order.code)||!order.status||order.at===null)throw Error('Neplatné ID, datum nebo stav objednávky.');
    Object.defineProperty(order,supplied,{value:columns});
    orders.push(order);
  }
  return orders;
}
export function mergeOrders(existing,updates,cutoff){
  const map=new Map(), codes=new Map();
  for(let o of [...existing,...updates]){
    const columns=o[supplied];
    let k=o.id?'id:'+o.id:'code:'+o.code;
    const oldKey=o.code?codes.get(o.code):null;
    const previous=map.get(k)||map.get(oldKey);
    if(oldKey&&oldKey!==k){
      if(!o.id&&oldKey.startsWith('id:')){o={...o,id:oldKey.slice(3)};k=oldKey;}
      else map.delete(oldKey);
    }
    // A reduced export can update status without erasing omitted contacts/evidence.
    // A present-but-empty CSV field still clears its value.
    if(columns){
      o={...o};
      if(previous){
        for(const field of ['code','payment','cod','ip','name','email','phone','total','currency'])
          if(!columns.has(field))o[field]=previous[field]??o[field];
        if(!columns.has('remark')&&!columns.has('shopRemark'))o.notes=previous.notes??o.notes;
        for(const prefix of ['billing','shipping']){
          const addr={...o[prefix]};
          for(const [key,suffix] of [['street','Street'],['number','House'],['city','City'],['zip','Zip'],['country','Country']]){
            if(!columns.has(prefix+suffix)&&!(key==='number'&&columns.has(prefix+'Street')))
              addr[key]=previous[prefix]?.[key]??addr[key];
          }
          o[prefix]=addr;
        }
      }
    }
    if(previous?.code&&previous.code!==o.code)codes.delete(previous.code);
    if(o.code)codes.set(o.code,k);
    map.set(k,o);
  }
  return [...map.values()].filter(o=>o.at>=cutoff);
}
