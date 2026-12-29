// Platform-independent comparison of orders. No browser APIs, requests or probabilities.
export const text = v => String(v ?? '').trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ');
export const email = v => String(v ?? '').trim().toLowerCase();
export function phone(v,country='cz'){
  let x=String(v??'').replace(/[^\d+]/g,'').replace(/^00/,'+');
  if(/^\d{9}$/.test(x)&&['cz','sk'].includes(country)) x=(country==='sk'?'+421':'+420')+x;
  if(/^42[01]\d{9}$/.test(x)) x='+'+x;
  return /^\+?\d{7,15}$/.test(x)?x:'';
}
export const postal = v => String(v??'').replace(/\s/g,'').toUpperCase();
export function parseDate(value){
  const s=String(value??'').trim();
  const c=s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d\d)(?::(\d\d))?)?$/);
  let d=c?Date.UTC(+c[3],+c[2]-1,+c[1],+(c[4]||0),+(c[5]||0),+(c[6]||0)):Date.parse(s);
  return Number.isFinite(d)?d:null;
}
function country(v){const c=text(v);return ['cz','ceska republika','cesko','czech republic','czechia'].includes(c)?'cz':['sk','slovensko','slovakia'].includes(c)?'sk':c;}
export function normalizeAddress(a={}){
  const raw=text(a.street).replace(/\b(?:c\.?\s*p\.?|c\.?\s*o\.?)\s*/g,'').trim();
  const m=raw.match(/^(.*?)\s+(\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?)$/);
  const number=text(a.house || m?.[2]).replace(/\s/g,'');
  const street=text(m?m[1]:raw).replace(/[.,]/g,'').trim();
  return {street,number,city:text(a.city),zip:postal(a.zip),country:country(a.country)};
}
export function normalizeOrder(o){
  return {
    id:String(o.id??'').trim(),code:String(o.code??'').trim(),
    at:typeof o.at==='number'?o.at:parseDate(o.date),status:String(o.status??'').trim(),
    payment:String(o.payment??'').trim(),name:text(o.name),email:email(o.email),phone:phone(o.phone,country(o.billing?.country||o.shipping?.country)||'cz'),
    billing:normalizeAddress(o.billing),shipping:normalizeAddress(o.shipping)
  };
}
const same=(a,b)=>Boolean(a&&b&&a===b);
function location(a,b){
  if(a.country&&b.country&&a.country!==b.country) return false;
  if(a.city&&b.city&&a.city!==b.city) return false;
  if(a.zip&&b.zip&&a.zip!==b.zip) return false;
  return same(a.city,b.city)||same(a.zip,b.zip);
}
function addressSimilarity(a,b){
  if(!location(a,b)||!same(a.street,b.street))return 0;
  return same(a.number,b.number)?2:1;
}
// Near matches are corroborating context only, never a high-risk signal alone.
function oneEdit(a,b){
  if(!a||!b||Math.min(a.length,b.length)<6||Math.abs(a.length-b.length)>1)return false;
  let i=0,j=0,e=0;
  while(i<a.length&&j<b.length){
    if(a[i]===b[j]){i++;j++;continue;}
    if(++e>1)return false;
    if(a.length>=b.length)i++;
    if(b.length>=a.length)j++;
  }
  return e+(a.length-i)+(b.length-j)<=1;
}
export function similarity(a,b){
  const reasons=[];
  const e=same(a.email,b.email), p=same(a.phone,b.phone), n=same(a.name,b.name);
  let address=0,local=false;
  for(const x of [a.shipping,a.billing])for(const y of [b.shipping,b.billing]){address=Math.max(address,addressSimilarity(x,y));local=local||location(x,y);}
  if(e) reasons.push('Stejný e-mail');
  if(p) reasons.push('Stejný telefon');
  if(n) reasons.push('Stejné jméno');
  else if(oneEdit(a.name,b.name)&&(e||p||address))reasons.push('Podobné jméno');
  if(address===2)reasons.push('Stejná adresa');
  else if(address===1)reasons.push('Stejná ulice a obec');
  // Shared streets, household addresses and names are only tentative matches.
  const confidence=e||p?'strong':n&&address===2?'strong':(n&&local)||address===2?'possible':n?'weak':'none';
  return {confidence,reasons};
}
export function statusKind(status,rules={}){
  const key=text(status);
  for(const k of ['uncollected','successful','cancelled']){
    if((rules[k]||[]).some(v=>text(v)===key))return k;
  }
  return 'unknown';
}
export function assess(order,history,rules={}){
  const matches=[],seen=new Set();
  for(const prev of history){
    const keys=[prev.id?'id:'+prev.id:null,prev.code?'code:'+prev.code:null].filter(Boolean);
    if(keys.some(k=>seen.has(k)))continue;for(const k of keys)seen.add(k);
    if((order.id&&prev.id===order.id)||(order.code&&prev.code===order.code))continue;
    if(order.at&&prev.at&&prev.at>order.at)continue;
    const m=similarity(order,prev);
    if(m.confidence==='none')continue;
    matches.push({id:prev.id,code:prev.code,at:prev.at,status:prev.status,payment:prev.payment,kind:statusKind(prev.status,rules),...m});
  }
  matches.sort((a,b)=>(b.at||0)-(a.at||0));
  const strong=matches.filter(m=>m.confidence==='strong'&&m.kind==='uncollected').length;
  const possible=matches.some(m=>m.kind==='uncollected'||m.kind==='cancelled');
  const successful=matches.filter(m=>m.kind==='successful').length;
  const level=strong>=2?'high':strong||possible?'review':'clear';
  return {level,strong,successful,matches:matches.slice(0,30),count:matches.length};
}
// Index only independent signals (street + locality may produce candidates but not establish identity).
export function makeIndex(history){
  const map=new Map();
  function keys(o){
    const out=[];
    if(o.email)out.push('e:'+o.email);
    if(o.phone)out.push('p:'+o.phone);
    if(o.name)out.push('n:'+o.name);
    for(const a of [o.shipping,o.billing])if(a.street){
      if(a.city)out.push('a:'+a.street+'|'+a.city);
      if(a.zip)out.push('z:'+a.street+'|'+a.zip);
    }
    return [...new Set(out)];
  }
  for(const o of history)for(const k of keys(o)){if(!map.has(k))map.set(k,[]);map.get(k).push(o);}
  return {query(o){return [...new Set(keys(o).flatMap(k=>map.get(k)||[]))];}};
}
