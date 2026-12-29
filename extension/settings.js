import {reasons,cleanTemplates,defaultTemplates} from './core/messages.js';
const $=id=>document.getElementById(id);
const send=async msg=>{const r=await chrome.runtime.sendMessage(msg);if(r?.error)throw Error(r.error);return r;};
const status=t=>{$('status').textContent=t;};
const lines=id=>$(id).value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
const origin=v=>{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('Zadejte platnou HTTPS adresu.');return u.origin;};
const presets=new Set(['30','90','180','365','1095','1825','3650','all']);
let templates=cleanTemplates(),templateKey=['cancelled','email'];
for(const [value,title] of Object.entries(reasons))$('template-reason').add(new Option(title,value));
function templateShow(){templateKey=[$('template-reason').value,$('template-channel').value];$('template-text').value=templates[templateKey[0]][templateKey[1]];}
$('template-text').oninput=()=>templates[templateKey[0]][templateKey[1]]=$('template-text').value;
$('template-reason').onchange=$('template-channel').onchange=templateShow;
$('template-reset').onclick=()=>{$('template-text').value=defaultTemplates[templateKey[0]][templateKey[1]];$('template-text').oninput();};
function periodShow(){const custom=$('period').value==='custom';$('custom-days').hidden=!custom;$('days').disabled=!custom;$('days').required=custom;}
$('period').onchange=periodShow;
periodShow();templateShow();
async function refresh(fill=false){
  const r=await send({type:'config'}),c=r.config,s=r.stats;
  $('stats').textContent=s.count+' objednávek · Poslední aktualizace: '+(s.lastSync?new Date(s.lastSync).toLocaleString('cs-CZ'):'zatím neproběhla')+(s.issue?' · '+s.issue:'');
  if(fill&&c){$('admin').value=c.adminOrigin+'/admin/';$('export').value=c.exportUrl;const v=c.historyDays===null?'all':String(c.historyDays);$('period').value=presets.has(v)?v:'custom';$('days').value=c.historyDays??180;periodShow();$('minutes').value=c.minutes;
    $('note-expressions').value=(c.noteExpressions||[]).join('\n');templates=cleanTemplates(c.templates);templateShow();
    for(const k of ['uncollected','successful','cancelled'])$(k).value=c.rules[k].join('\n');}
}
$('settings').addEventListener('submit',async e=>{
  e.preventDefault();try{
    const adminOrigin=origin($('admin').value),exportUrl=$('export').value.trim();
    const origins=[adminOrigin+'/*',...(exportUrl?[origin(exportUrl)+'/*']:[])];
    // Permission request is initiated directly from the user gesture.
    if(!await chrome.permissions.request({origins:[...new Set(origins)]}))throw Error('Přístup k doméně nebyl povolen.');
    await send({type:'configure',config:{adminOrigin,exportUrl,historyDays:$('period').value==='custom'?$('days').value:$('period').value,minutes:$('minutes').value,noteExpressions:lines('note-expressions'),templates,
      rules:{uncollected:lines('uncollected'),cancelled:lines('cancelled'),successful:lines('successful')}}});
    status('Uloženo. Otevřete nebo obnovte kartu administrace Shoptet.');await refresh();
  }catch(e){status(e.message);}
});
$('csv').addEventListener('change',async e=>{try{
  const file=e.target.files[0];if(!file)return;if(file.size>40_000_000)throw Error('Max. 40 MB.');
  $('csv').disabled=true;status('Probíhá import historie…');
  const bytes=await file.arrayBuffer();let csv;
  try{csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{csv=new TextDecoder('windows-1250').decode(bytes);}
  const r=await send({type:'import',csv});status('Import hotov. Uloženo '+r.count+' objednávek.');await refresh();
}catch(e){status(e.message);}finally{e.target.value='';$('csv').disabled=false;}});
$('sync').onclick=async()=>{try{$('sync').disabled=true;status('Probíhá synchronizace…');const r=await send({type:'sync'});status(r.ok?'Aktualizováno: '+r.count+' objednávek.':r.message);await refresh();}catch(e){status(e.message);}finally{$('sync').disabled=false;}};
$('reset').onclick=async()=>{if(!confirm('Opravdu odpojit e-shop a vymazat lokální data?'))return;
  try{await send({type:'reset'});$('settings').reset();templates=cleanTemplates();periodShow();templateShow();await refresh();status('Data odstraněna.');}catch(e){status(e.message);}};
refresh(true).catch(e=>status(e.message));
