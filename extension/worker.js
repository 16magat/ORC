import {assess,makeIndex,normalizeOrder} from './core/match.js';
import {parseExport,mergeOrders} from './core/csv.js';
import {days,httpsUrl,exportSince} from './core/sync.js';

chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}).catch(()=>{});
const defaults={historyDays:180,minutes:5,rules:{uncollected:[],cancelled:['Stornována','Storno'],successful:[]}};
const MAX_BYTES=20_000_000;
const LIMIT=7_800_000;
const KEY='riskCheck';
const SCRIPT='risk-check-admin';
let inFlight=null;
const blank=()=>({config:null,orders:[],cursor:null,lastSync:null,issue:'',version:0});
async function load(){return (await chrome.storage.local.get(KEY))[KEY]||blank();}
async function persist(data){
  if(new TextEncoder().encode(JSON.stringify(data)).length>LIMIT)throw Error('Historie je příliš velká. Zkraťte období historie.');
  await chrome.storage.local.set({[KEY]:data});
}
async function configureScript(config){
  const scripts=await chrome.scripting.getRegisteredContentScripts({ids:[SCRIPT]});
  if(scripts.length)await chrome.scripting.unregisterContentScripts({ids:[SCRIPT]});
  if(config?.adminOrigin){
    await chrome.scripting.registerContentScripts([{id:SCRIPT,matches:[config.adminOrigin+'/admin/*',config.adminOrigin+'/admin'],
      js:['panel.js'],css:['panel.css'],runAt:'document_idle',persistAcrossSessions:true}]);
  }
}
async function ensureAlarm(config){
  await chrome.alarms.clear('risk-sync');
  if(config?.exportUrl)await chrome.alarms.create('risk-sync',{periodInMinutes:config.minutes});
}
async function boot(){
  await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
  const data=await load();
  const cfg=data.config;
  if(cfg){
    // Dynamic registrations persist; only recreate if missing.
    if(!(await chrome.scripting.getRegisteredContentScripts({ids:[SCRIPT]})).length)await configureScript(cfg);
    if(cfg.exportUrl&&!(await chrome.alarms.get('risk-sync')))await ensureAlarm(cfg);
    if(cfg.exportUrl)await sync();
  }
}
chrome.runtime.onInstalled.addListener(()=>{boot().catch(()=>{});});
chrome.runtime.onStartup.addListener(()=>{boot().catch(()=>{});});
chrome.action.onClicked.addListener(()=>chrome.runtime.openOptionsPage());
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='risk-sync')sync().catch(()=>{});});
async function configure(input,resetConfirmed){
  const old=await load(), adminOrigin=httpsUrl(input.adminOrigin).origin;
  const exportUrl=input.exportUrl?httpsUrl(input.exportUrl).href:'';
  const origins=[adminOrigin+'/*',...(exportUrl?[httpsUrl(exportUrl).origin+'/*']:[])];
  if(!await chrome.permissions.contains({origins}))throw Error('Chybí schválený přístup k doméně.');
  if(old.config?.adminOrigin&&old.config.adminOrigin!==adminOrigin&&!resetConfirmed)throw Error('Nejdříve vymažte údaje před připojením jiného e-shopu.');
  const changed=old.config?.adminOrigin!==adminOrigin||old.config?.exportUrl!==exportUrl;
  const config={adminOrigin,exportUrl,historyDays:Math.max(30,Math.min(365,Number(input.historyDays)||180)),
    minutes:Math.max(5,Math.min(60,Number(input.minutes)||5)),rules:{}};
  for(const name of Object.keys(defaults.rules)){
    config.rules[name]=Array.isArray(input.rules?.[name])?input.rules[name].map(x=>String(x).trim()).filter(Boolean).slice(0,40):defaults.rules[name];
  }
  const base=old.config?.adminOrigin===adminOrigin?old:blank();
  await persist({...base,config,version:old.version+1,orders:base.orders.filter(o=>o.at>=Date.now()-config.historyDays*days),
    cursor:changed?null:old.cursor,lastSync:changed?null:old.lastSync,issue:''});
  await configureScript(config);
  await ensureAlarm(config);
  if(old.config?.exportUrl){const prior=httpsUrl(old.config.exportUrl).origin+'/*';if(!origins.includes(prior))await chrome.permissions.remove({origins:[prior]});}
  if(config.exportUrl)sync().catch(()=>{});
}
function sync(){
  if(inFlight)return inFlight;
  inFlight=syncNow().finally(()=>inFlight=null);return inFlight;
}
async function syncNow(){
  const initial=await load(), cfg=initial.config;
  if(!cfg?.exportUrl)return {ok:false,message:'Nejprve nastavte export.'};
  const started=Date.now();
  try{
    const since=Math.max(started-cfg.historyDays*days,(initial.cursor||0)-300000);
    const url=exportSince(cfg.exportUrl,since);
    const resp=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(60000)});
    if(!resp.ok)throw Error('Export je nedostupný (HTTP '+resp.status+').');
    if(Number(resp.headers.get('content-length'))>MAX_BYTES)throw Error('Export je příliš velký.');
    const reader=resp.body.getReader(), chunks=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
      if(size>MAX_BYTES){await reader.cancel();throw Error('Export je příliš velký.');}chunks.push(value);}}
    finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    let csv;try{csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{csv=new TextDecoder('windows-1250').decode(bytes);}
    const updates=parseExport(csv), latest=await load();
    if(latest.version!==initial.version)return {ok:false,message:'Nastavení se změnilo.'};
    const orders=mergeOrders(latest.orders,updates,started-cfg.historyDays*days);
    await persist({...latest,orders,cursor:started,lastSync:Date.now(),issue:''});
    return {ok:true,count:orders.length};
  }catch(e){
    // Do not surface fetch URLs or credentials; do not advance a failed cursor.
    const msg=e.message?.startsWith('Export')||e.message?.startsWith('Chybí')||e.message?.startsWith('Neplatné')||e.message?.startsWith('Nesouhlasí')||e.message?.startsWith('Očekáván')||e.message?.startsWith('Historie')?e.message:'Synchronizace se nezdařila. Zkontrolujte odkaz a připojení.';
    const current=await load();
    if(current.version===initial.version)await persist({...current,issue:msg});
    return {ok:false,message:msg};
  }
}
async function importCsv(csv){
  if(typeof csv!=='string'||csv.length>MAX_BYTES)throw Error('Soubor je příliš velký.');
  const data=await load();if(!data.config)throw Error('Nejprve nastavte e-shop.');
  const orders=mergeOrders(data.orders,parseExport(csv),Date.now()-data.config.historyDays*days);
  await persist({...data,orders,lastSync:data.config.exportUrl?data.lastSync:Date.now(),issue:'',version:data.version+1});
  return orders.length;
}
async function reset(){
  const old=await load();
  const data={...blank(),version:old.version+1};
  await persist(data);await configureScript(null);await ensureAlarm(null);
  if(old.config){
    const origins=[old.config.adminOrigin+'/*',...(old.config.exportUrl?[httpsUrl(old.config.exportUrl).origin+'/*']:[])];
    await chrome.permissions.remove({origins:[...new Set(origins)]});
  }
}
function meta(data){
  const isStale=Boolean(data.issue)||!data.lastSync||Date.now()-data.lastSync>(data.config?.minutes||5)*3*60000;
  return {lastSync:data.lastSync,issue:data.issue,count:data.orders.length,isStale,rulesConfigured:Boolean(data.config?.rules.uncollected.length),hasExport:Boolean(data.config?.exportUrl)};
}
function orderMap(orders){const map=new Map();for(const o of orders){if(o.id)map.set('id:'+o.id,o);if(o.code)map.set('code:'+o.code,o);}return map;}
async function handle(msg,sender){
  const extPage=sender.url?.startsWith(chrome.runtime.getURL(''));
  if(extPage){
    switch(msg.type){
      case 'config':{const d=await load();return {config:d.config,stats:meta(d),defaults};}
      case 'configure':await configure(msg.config,msg.resetConfirmed);return {ok:true};
      case 'import':return {ok:true,count:await importCsv(msg.csv)};
      case 'reset':await reset();return {ok:true};
      case 'sync':return sync();
    }
  }
  const data=await load(), cfg=data.config;
  let page;try{page=new URL(sender.url);}catch{return {error:'Nepovolená stránka.'};}
  if(!cfg||page.origin!==cfg.adminOrigin||!(/^\/admin(?:\/|$)/.test(page.pathname)))return {error:'Nepřipojený e-shop.'};
  if(msg.type==='options'){await chrome.runtime.openOptionsPage();return {ok:true};}
  if(msg.type==='sync')return sync();
  const info=meta(data);
  if(msg.type==='summary')return info;
  const map=orderMap(data.orders),index=makeIndex(data.orders);
  if(msg.type==='batch'){
    const result={};for(const item of (msg.items||[]).slice(0,100)){
      const id=String(item.id||''),code=String(item.code||'');
      const o=map.get('id:'+id)||map.get('code:'+code);
      if(o){const a=assess(o,index.query(o),cfg.rules);result[item.key]={level:a.level,strong:a.strong,count:a.count};}
    }
    return {result,info};
  }
  if(msg.type==='order'){
    const id=String(msg.id||''),code=String(msg.code||'');
    const imported=map.get('id:'+id)||map.get('code:'+code);
    let order=imported;
    if(msg.visible&& (id||code)){
      const v=normalizeOrder({...msg.visible,id,code,at:imported?.at||Date.now(),status:imported?.status||''});
      // No risk result for a record with no available identity fields.
      if(v.email||v.phone||v.shipping.street||v.billing.street) order=imported?{
        ...imported,email:v.email||imported.email,phone:v.phone||imported.phone,name:v.name||imported.name,
        shipping:v.shipping.street?v.shipping:imported.shipping,billing:v.billing.street?v.billing:imported.billing
      }:v;
    }
    if(!order||!(order.email||order.phone||order.shipping.street||order.billing.street))return {found:false,info};
    return {found:true,code:order.code||code,id:order.id||id,assessment:assess(order,index.query(order),cfg.rules),info};
  }
  return {error:'Neznámá operace.'};
}
chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  handle(msg,sender).then(sendResponse).catch(e=>sendResponse({error:e.message?.startsWith('http')?'Operace se nezdařila.':e.message||'Operace se nezdařila.'}));
  return true;
});
