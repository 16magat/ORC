const $=id=>document.getElementById(id);
const send=async msg=>{const r=await chrome.runtime.sendMessage(msg);if(r?.error)throw Error(r.error);return r;};
const status=t=>{$('status').textContent=t;};
const lines=id=>$(id).value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
const origin=v=>{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('Zadejte platnou HTTPS adresu.');return u.origin;};
async function refresh(fill=false){
  const r=await send({type:'config'}),c=r.config,s=r.stats;
  $('stats').textContent=s.count+' objednávek · Poslední aktualizace: '+(s.lastSync?new Date(s.lastSync).toLocaleString('cs-CZ'):'zatím neproběhla')+(s.issue?' · '+s.issue:'');
  if(fill&&c){$('admin').value=c.adminOrigin+'/admin/';$('export').value=c.exportUrl;$('days').value=c.historyDays;$('minutes').value=c.minutes;
    for(const k of ['uncollected','successful','cancelled'])$(k).value=c.rules[k].join('\n');}
}
$('settings').addEventListener('submit',async e=>{
  e.preventDefault();try{
    const adminOrigin=origin($('admin').value),exportUrl=$('export').value.trim();
    const origins=[adminOrigin+'/*',...(exportUrl?[origin(exportUrl)+'/*']:[])];
    // Permission request is initiated directly from the user gesture.
    if(!await chrome.permissions.request({origins:[...new Set(origins)]}))throw Error('Přístup k doméně nebyl povolen.');
    await send({type:'configure',config:{adminOrigin,exportUrl,historyDays:$('days').value,minutes:$('minutes').value,
      rules:{uncollected:lines('uncollected'),cancelled:lines('cancelled'),successful:lines('successful')}}});
    status('Uloženo. Otevřete nebo obnovte kartu administrace Shoptet.');await refresh();
  }catch(e){status(e.message);}
});
$('csv').addEventListener('change',async e=>{try{
  const file=e.target.files[0];if(!file)return;if(file.size>20_000_000)throw Error('Max. 20 MB.');
  const bytes=await file.arrayBuffer();let csv;
  try{csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{csv=new TextDecoder('windows-1250').decode(bytes);}
  const r=await send({type:'import',csv});status('Import hotov. Uloženo '+r.count+' objednávek.');await refresh();
}catch(e){status(e.message);}finally{e.target.value='';}});
$('sync').onclick=async()=>{try{$('sync').disabled=true;status('Probíhá synchronizace…');const r=await send({type:'sync'});status(r.ok?'Aktualizováno: '+r.count+' objednávek.':r.message);await refresh();}catch(e){status(e.message);}finally{$('sync').disabled=false;}};
$('reset').onclick=async()=>{if(!confirm('Opravdu odpojit e-shop a vymazat lokální data?'))return;
  try{await send({type:'reset'});$('settings').reset();await refresh();status('Data odstraněna.');}catch(e){status(e.message);}};
refresh(true).catch(e=>status(e.message));
