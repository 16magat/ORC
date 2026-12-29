// Plain text templates; never send, mutate orders, or contact an outside service.
export const reasons={
  cancelled:'Opakovaně stornované objednávky',uncollected:'Dříve nepřevzaté zásilky',
  expensive:'Vysoká hodnota objednávky',last:'Poslední kus skladem',
  deposit:'Požadavek na zálohu',prepaid:'Požadavek na platbu předem',custom:'Vlastní důvod'
};
const lead={
  cancelled:'v souvislosti s předchozími stornovanými objednávkami Vás prosíme o potvrzení aktuální objednávky',
  uncollected:'vzhledem k předchozím nepřevzatým zásilkám Vás prosíme o potvrzení aktuální objednávky',
  expensive:'vzhledem k vyšší hodnotě objednávky Vás prosíme o částečnou platbu předem',
  last:'vzhledem k poslednímu dostupnému kusu zboží Vás prosíme o potvrzení objednávky',
  deposit:'rádi bychom Vás požádali o úhradu zálohy',
  prepaid:'rádi bychom Vás požádali o platbu předem',
  custom:'{{reason}}'
};
export const defaultTemplates=Object.fromEntries(Object.keys(reasons).map(k=>{
  const pay=k==='prepaid'?'Prosíme o úhradu celé částky{{totalText}} před odesláním.':'Prosíme o úhradu zálohy {{deposit}}. Zbývající částku lze uhradit dobírkou.';
  return [k,{email:'{{greeting}}\n\n'+lead[k]+'{{orderText}}. '+pay+'\n\nDěkujeme za pochopení.{{signature}}',
    sms:'{{greeting}} '+lead[k]+'{{orderText}}. '+(k==='prepaid'?'Prosíme o platbu předem{{totalText}}.':'Prosíme o zálohu {{deposit}}.')+' Děkujeme.{{signature}}'}];
}));
export function cleanTemplates(input={}){
  return Object.fromEntries(Object.keys(reasons).map(k=>[k,Object.fromEntries(['email','sms'].map(c=>{
    const v=input[k]?.[c];return [c,typeof v==='string'&&v.trim()?v.slice(0,4000):defaultTemplates[k][c]];
  }))]));
}
export function prepareMessage(input,templates){
  const {reason,channel='email'}=input;
  if(!Object.hasOwn(reasons,reason)||!['email','sms'].includes(channel))throw Error('Vyberte důvod a typ zprávy.');
  const percent=Number(input.percent);
  if(!Number.isFinite(percent)||percent<=0||percent>100)throw Error('Záloha musí být 0–100 % (více než nula).');
  const total=input.total===null||input.total===''||input.total===undefined?null:Number(input.total);
  const forced=input.amount===null||input.amount===''||input.amount===undefined?null:Number(input.amount);
  if(total!==null&&(!Number.isFinite(total)||total<=0||total>1e9))throw Error('Zadejte platnou hodnotu objednávky.');
  if(forced!==null&&(!Number.isFinite(forced)||forced<=0||forced>1e9||total===null||forced>total))throw Error('Pro vlastní zálohu zadejte platnou částku a hodnotu objednávky.');
  const amount=forced??(total===null?null:Math.round(total*percent)/100);
  if(amount!==null&&amount<=0&&reason!=='prepaid')throw Error('Záloha po zaokrouhlení musí být kladná.');
  const currency=String(input.currency||'').trim().toUpperCase();
  if(amount!==null&&!/^[A-Z]{3}$/.test(currency))throw Error('Zadejte měnu (např. CZK).');
  const fmt=n=>new Intl.NumberFormat('cs-CZ',{maximumFractionDigits:2}).format(n);
  const actualPercent=forced===null?percent:100*forced/total;
  const name=String(input.name||'').trim();
  const greeting=input.greeting==='male'&&name?'Vážený pane '+name+',':input.greeting==='female'&&name?'Vážená paní '+name+',':'Dobrý den,';
  const custom=String(input.custom||'').trim();
  if(reason==='custom'&&!custom)throw Error('Zadejte vlastní důvod.');
  const order=String(input.code||'').trim(),shop=String(input.shop||'').trim();
  const unit=currency==='CZK'?'Kč':currency;
  const deposit=fmt(actualPercent)+' %'+(amount===null?'':' ('+fmt(amount)+' '+unit+')');
  const fields={greeting,reason:custom,orderText:order?' č. '+order:'',totalText:total===null?'':' ('+fmt(total)+' '+unit+')',deposit,signature:shop?'\n'+shop:''};
  return {text:cleanTemplates(templates)[reason][channel].replace(/\{\{(\w+)\}\}/g,(m,k)=>Object.hasOwn(fields,k)?fields[k]:m),amount,percent:actualPercent};
}
