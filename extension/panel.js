(() => {
  if(document.getElementById('orc-panel'))return;
  const make=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
  const send=async msg=>{try{const r=await chrome.runtime.sendMessage(msg);if(r?.error)throw Error(r.error);return r;}catch(e){return {error:e.message||'Rozšíření není dostupné.'};}};
  const panel=make('aside');panel.id='orc-panel';
  const head=make('button','orc-head','Order Risk Check');head.type='button';head.setAttribute('aria-expanded','false');
  const body=make('div','orc-body');body.hidden=true;
  const info=make('p','orc-meta','Načítání…');
  const form=make('form','orc-form');const code=make('input');code.placeholder='Číslo objednávky';code.setAttribute('aria-label','Číslo objednávky');const check=make('button','orc-btn','Prověřit');check.type='submit';form.append(code,check);
  const results=make('div','orc-results');results.setAttribute('aria-live','polite');
  const composer=make('section','orc-composer');composer.hidden=true;
  const foot=make('div','orc-foot');const sync=make('button','orc-btn','Obnovit');const settings=make('button','orc-btn','Nastavení');sync.type=settings.type='button';foot.append(sync,settings);
  const hint=make('p','orc-hint','Výsledek je pomůcka pro kontrolu. Objednávku vždy posuzuje pracovník.');
  body.append(info,form,results,composer,foot,hint);panel.append(head,body);document.body.append(panel);
  const show=()=>{body.hidden=false;head.setAttribute('aria-expanded','true');};
  head.onclick=()=>{body.hidden=!body.hidden;head.setAttribute('aria-expanded',String(!body.hidden));if(!body.hidden)lookup();};
  function renderInfo(s){
    if(!s){info.textContent='Údaje nejsou dostupné.';return;}
    info.textContent=(s.count||0)+' objednávek · '+(s.lastSync?'aktualizace '+new Date(s.lastSync).toLocaleString('cs-CZ'):'bez historie');
    if(s.isStale)info.textContent+=' · Historie nemusí být aktuální.';
    if(!s.rulesConfigured)info.textContent+=' · Nastavte stav nevyzvednutých zásilek.';
    if(s.issue)info.textContent+=' · '+s.issue;
  }
  function ref(url){
    let u;try{u=new URL(url,location.href);}catch{return null;}
    if(u.origin!==location.origin||!/^\/admin\//i.test(u.pathname))return null;
    const isDetail=/\/(?:objednavky|orders?)[-\/](?:detail|edit)(?:\/|$)/i.test(u.pathname);
    if(!isDetail)return null;
    const id=u.searchParams.get('id')||u.searchParams.get('orderId')||'',c=u.searchParams.get('code')||'';
    return /^\d+$/.test(id)||/^[\w-]{3,30}$/.test(c)?{id,code:c,url:u.pathname+u.search}:null;
  }
  function formValue(selectors){
    for(const sel of selectors){
      const el=document.querySelector(sel);
      if(!el||el.type==='hidden'||!el.getClientRects().length)continue;
      const val=String(el.value??el.textContent??'').trim();if(val)return val;
    }
    return '';
  }
  function visibleFields(){
    const read=keys=>formValue(keys.flatMap(k=>['input[name="'+k+'"]','input[id="'+k+'"]','[data-field="'+k+'"]']));
    const addr=p=>({street:read([p+'Street']),house:read([p+'HouseNumber']),city:read([p+'City']),zip:read([p+'Zip']),country:read([p+'CountryCode'])});
    return {ip:read(['customerIpAddress']),email:read(['email','customerEmail','orderEmail','billEmail']),phone:read(['phone','customerPhone','billPhone']),name:read(['deliveryFullName','billFullName','fullName']),billing:addr('bill'),shipping:addr('delivery')};
  }
  const isList=()=>/^\/admin\/(?:prehled-objednavek|objednavky|orders?)\/?$/i.test(location.pathname);
  function badge(level,stats,sufficient=true,count=0){
    if(level==='high')return {cls:'orc-high',text:'Vyšší riziko'};
    if(level==='review')return {cls:'orc-review',text:'Prověřit'};
    if(!sufficient||!stats?.count||stats.isStale)return {cls:'orc-unknown',text:'Nedostatek údajů'};
    // Without mapped delivery outcomes, absence of warnings is not a verified clear result.
    if(!stats.rulesConfigured)return {cls:'orc-unknown',text:count?'Shody bez varování':'Bez zjištěných shod'};
    return {cls:'orc-clear',text:count?'Bez rizikových shod':'Bez zjištěných shod'};
  }
  let selectedOrder=null,composeSeq=0;
  function showComposer(order){
    composeSeq++;composer.replaceChildren();composer.hidden=false;
    const heading=make('h3','','Připravit zprávu');
    const fields={};
    function field(key,title,tag='input',options=[]){
      const wrapper=make('div','orc-message-field'),label=make('label','',title),el=make(tag);
      el.id='orc-message-'+key;label.htmlFor=el.id;
      if(tag==='select')for(const [v,t] of options){const o=make('option','',t);o.value=v;el.append(o);}
      wrapper.append(label,el);fields[key]=el;composer.append(wrapper);return el;
    }
    composer.append(heading);
    field('reason','Důvod','select',[['','Vyberte důvod'],['cancelled','Opakovaně stornované objednávky'],['uncollected','Dříve nepřevzaté zásilky'],['expensive','Vysoká hodnota objednávky'],['last','Poslední kus skladem'],['deposit','Požadavek na zálohu'],['prepaid','Požadavek na platbu předem'],['custom','Vlastní důvod']]);
    field('custom','Vlastní důvod').parentElement.hidden=true;
    fields.reason.onchange=()=>{fields.custom.parentElement.hidden=fields.reason.value!=='custom';};
    field('channel','Typ zprávy','select',[['email','E-mail'],['sms','SMS']]);
    field('greeting','Oslovení','select',[['neutral','Dobrý den'],['male','Vážený pane'],['female','Vážená paní']]);
    field('name','Jméno nebo oslovení').value=order.customerName||'';
    field('code','Číslo objednávky').value=order.code||order.id||'';
    field('total','Hodnota objednávky').value=order.total??'';
    fields.total.type='number';fields.total.min='0.01';fields.total.step='0.01';
    field('currency','Měna (ISO, např. CZK)').value=order.currency||'';
    fields.currency.maxLength=3;
    field('percent','Záloha (%)').value='10';fields.percent.type='number';fields.percent.min='0.01';fields.percent.max='100';fields.percent.step='0.01';
    field('amount','Vlastní záloha (částka, volitelné)').type='number';fields.amount.min='0.01';fields.amount.step='0.01';
    field('shop','Název e-shopu');
    const actions=make('div','orc-foot');
    const generate=make('button','orc-btn','Vytvořit text'),copy=make('button','orc-btn','Kopírovat text'),close=make('button','orc-btn','Zavřít');
    generate.type=copy.type=close.type='button';actions.append(generate,copy,close);
    const note=make('p','orc-hint','Důvod vždy ověřte. Bez hodnoty objednávky bude uvedeno jen procento zálohy. Zprávu lze upravit; nic se neodesílá.');
    const output=field('output','Text zprávy','textarea');output.rows=7;
    const status=make('p','orc-hint');status.setAttribute('role','status');
    composer.append(actions,note,status);
    close.onclick=()=>{composeSeq++;composer.hidden=true;composer.replaceChildren();};
    generate.onclick=async()=>{
      const seq=++composeSeq, input=Object.fromEntries(Object.entries(fields).filter(([k])=>k!=='output').map(([k,e])=>[k,e.value]));
      const r=await send({type:'message',input});if(seq!==composeSeq)return;
      if(r.error){status.textContent=r.error;return;}
      output.value=r.text||'';status.textContent=r.amount===null?'Text připraven. Doplňte částku, pokud je potřeba.':'Text připraven. Zkontrolujte důvod i částku.';
    };
    copy.onclick=async()=>{
      if(!output.value.trim()){status.textContent='Nejdříve připravte text.';return;}
      try{await navigator.clipboard.writeText(output.value);status.textContent='Text zkopírován.';}
      catch{output.focus();output.select();let ok=false;try{ok=document.execCommand('copy');}catch{}status.textContent=ok?'Text zkopírován.':'Text označen. Zkopírujte jej ručně.';}
    };
  }
  let lookupCall=0;
  async function lookup(explicit){
    const t=++lookupCall;
    const detail=ref(location.href);
    const requested=typeof explicit==='object'?explicit:explicit?{code:explicit}:!detail&&code.value.trim()?{code:code.value.trim()}:null;
    if(!detail&&!requested){renderInfo(await send({type:'summary'}));return;}
    const r=await send({type:'order',id:requested?requested.id:detail?.id,code:requested?requested.code:detail?.code,visible:!requested&&detail?visibleFields():null});
    if(t!==lookupCall)return;
    renderInfo(r.info);results.replaceChildren();
    if(r.error){results.append(make('p','orc-hint',r.error));return;}
    if(!r.found){composeSeq++;composer.hidden=true;composer.replaceChildren();selectedOrder=null;results.append(make('p','orc-hint','Objednávka zatím není v historii nebo nelze přečíst kontaktní údaje. Obnovte export či zadejte číslo objednávky.'));return;}
    if(r.code)code.value=r.code;
    const key=r.id?'id:'+r.id:'code:'+r.code;
    if(selectedOrder!==key){composeSeq++;composer.hidden=true;composer.replaceChildren();selectedOrder=key;}
    const a=r.assessment,b=badge(a.level,r.info,r.sufficient!==false,a.count);
    results.append(make('div','orc-pill '+b.cls,b.text),
      make('p','orc-meta','Shody: '+a.count+' · předchozí nevyzvednuté (silná shoda): '+a.strong+' · úspěšné: '+a.successful));
    if(a.count){
      const list=make('ul','orc-list');
      for(const m of a.matches){
        const li=make('li');if(/^\d+$/.test(m.id)){
          const link=make('a','',m.code||m.id);const base=detail?.url?.split('?')[0]||'/admin/objednavky-detail/';
          link.href=base+'?id='+encodeURIComponent(m.id);li.append(link);
        }else li.append(make('strong','',m.code||'Objednávka'));
        li.append(make('span','orc-match',' · '+m.status),make('div','orc-hint',(m.confidence==='weak'?'Slabá shoda: ':'')+m.reasons.join(', ')));
        if(m.notes?.length)li.append(make('div','orc-hint',m.notes.join(' · ')));
        list.append(li);
      }
      results.append(list);
    }
    const prepare=make('button','orc-btn','Připravit zprávu');prepare.type='button';prepare.onclick=()=>showComposer(r);results.append(prepare);
  }
  form.onsubmit=e=>{e.preventDefault();lookup(code.value.trim());};
  sync.onclick=async()=>{sync.disabled=true;info.textContent='Synchronizace…';const r=await send({type:'sync'});sync.disabled=false;if(!r.ok)info.textContent=r.message||r.error||'Synchronizace se nezdařila.';await refresh(true);};
  settings.onclick=()=>send({type:'options'});
  let active=false,lastPath='',timer=null;
  async function refresh(force=false){
    if(active)return;active=true;
    try{
      const changed=lastPath!==location.href;
      lastPath=location.href;
      const detail=ref(location.href);
      if(changed&&!detail){lookupCall++;composeSeq++;composer.hidden=true;composer.replaceChildren();selectedOrder=null;results.replaceChildren();code.value='';}
      if(detail&&(changed||force)&& (changed||composer.hidden)){if(changed)show();await lookup();}
      else if(changed||force)renderInfo(await send({type:'summary'}));
      if(!isList()){document.querySelectorAll('.orc-order-badge').forEach(el=>el.remove());return;}
      const path=location.href;
      const links=[...document.querySelectorAll('a[href]')].filter(a=>!panel.contains(a));
      const candidates=[],seen=new Set();
      for(const a of links){
        const r=ref(a.href);if(!r)continue;
        const row=a.closest('tr,[role="row"]');
        const displayed=a.textContent.trim();
        if(!row||seen.has(row)||!a.getClientRects().length||!(/^[\w-]{2,30}$/.test(displayed)))continue;
        seen.add(row);const k=r.id?'id:'+r.id:'code:'+r.code;
        candidates.push({row,a,id:r.id,code:r.code||(/^[\w-]{3,30}$/.test(a.textContent.trim())?a.textContent.trim():''),key:k});
        if(candidates.length>=100)break;
      }
      for(const el of document.querySelectorAll('.orc-order-badge'))if(!seen.has(el.closest('tr,[role="row"]')))el.remove();
      if(!candidates.length)return;
      const response=await send({type:'batch',items:candidates.map(({id,code,key})=>({id,code,key}))});
      if(!response.result||location.href!==path||!isList())return;
      renderInfo(response.info);
      for(const c of candidates){
        let el=c.row.querySelector('.orc-order-badge');const r=response.result[c.key];
        const b=r?badge(r.level,response.info,r.sufficient!==false,r.count):{cls:'orc-unknown',text:'Čeká na export'};
        if(!el){el=make('button','orc-order-badge');el.type='button';c.a.after(el);}
        el.title=r?'Shody: '+(r.count||0)+' · silné nevyzvednuté: '+(r.strong||0):'Objednávka zatím není v exportu';
        el.onclick=e=>{e.preventDefault();e.stopPropagation();show();lookup({id:c.id,code:c.code});};
        const cls='orc-order-badge '+b.cls;if(el.className!==cls)el.className=cls;if(el.textContent!==b.text)el.textContent=b.text;
      }
    }finally{active=false;}
  }
  const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>refresh(),350);};
  new MutationObserver(records=>{if(records.some(r=>!panel.contains(r.target)&&!r.target.closest?.('.orc-order-badge')))schedule();}).observe(document.body,{childList:true,subtree:true});
  // Updated exports are picked up without reloading the administration page.
  setInterval(()=>refresh(true),30000);refresh(true);
})();
