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
  const foot=make('div','orc-foot');const sync=make('button','orc-btn','Obnovit');const settings=make('button','orc-btn','Nastavení');sync.type=settings.type='button';foot.append(sync,settings);
  const hint=make('p','orc-hint','Výsledek je pomůcka pro kontrolu. Objednávku vždy posuzuje pracovník.');
  body.append(info,form,results,foot,hint);panel.append(head,body);document.body.append(panel);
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
    return {email:read(['email','customerEmail','orderEmail','billEmail']),phone:read(['phone','customerPhone','billPhone']),name:read(['deliveryFullName','billFullName','fullName']),billing:addr('bill'),shipping:addr('delivery')};
  }
  function badge(level,stats){
    if(!stats?.rulesConfigured&&level==='clear')return {cls:'orc-unknown',text:'Nastavit stavy'};
    if(stats?.isStale&&level==='clear')return {cls:'orc-unknown',text:'Neaktuální historie'};
    return {cls:level==='high'?'orc-high':level==='review'?'orc-review':'orc-clear',
      text:level==='high'?'Vyšší riziko':level==='review'?'Prověřit':'Bez nálezu'};
  }
  let lookupCall=0;
  async function lookup(explicit){
    const t=++lookupCall;
    const detail=ref(location.href);
    const requested=explicit||(!detail?code.value.trim():'');
    if(!detail&&!requested){renderInfo(await send({type:'summary'}));return;}
    const r=await send({type:'order',id:requested?'':detail?.id,code:requested||detail?.code,visible:!requested&&detail?visibleFields():null});
    if(t!==lookupCall)return;
    renderInfo(r.info);results.replaceChildren();
    if(r.error){results.append(make('p','orc-hint',r.error));return;}
    if(!r.found){results.append(make('p','orc-hint','Objednávka zatím není v historii nebo nelze přečíst kontaktní údaje. Obnovte export či zadejte číslo objednávky.'));return;}
    if(r.code)code.value=r.code;
    const a=r.assessment,b=badge(a.level,r.info);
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
        list.append(li);
      }
      results.append(list);
    }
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
      if(detail&&(changed||force)){if(changed)show();await lookup();}
      else if(!detail&&(changed||force))renderInfo(await send({type:'summary'}));
      const links=[...document.querySelectorAll('a[href]')].filter(a=>!panel.contains(a));
      const candidates=[],seen=new Set();
      for(const a of links){
        const r=ref(a.href);if(!r)continue;
        const row=a.closest('tr,[role="row"]');if(!row||seen.has(row))continue;
        seen.add(row);const k=r.id?'id:'+r.id:'code:'+r.code;
        candidates.push({row,a,id:r.id,code:r.code||(/^[\w-]{3,30}$/.test(a.textContent.trim())?a.textContent.trim():''),key:k});
        if(candidates.length>=100)break;
      }
      if(!candidates.length)return;
      const response=await send({type:'batch',items:candidates.map(({id,code,key})=>({id,code,key}))});
      if(!response.result)return;
      for(const c of candidates){
        let el=c.row.querySelector('.orc-order-badge');const r=response.result[c.key];
        const b=r?badge(r.level,response.info):{cls:'orc-unknown',text:'Čeká na export'};
        if(!el){el=make('span','orc-order-badge');c.a.after(el);}
        const cls='orc-order-badge '+b.cls;if(el.className!==cls)el.className=cls;if(el.textContent!==b.text)el.textContent=b.text;
      }
    }finally{active=false;}
  }
  const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>refresh(),350);};
  new MutationObserver(records=>{if(records.some(r=>!panel.contains(r.target)&&!r.target.closest?.('.orc-order-badge')))schedule();}).observe(document.body,{childList:true,subtree:true});
  // Updated exports are picked up without reloading the administration page.
  setInterval(()=>refresh(true),30000);refresh(true);
})();
