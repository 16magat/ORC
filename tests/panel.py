"""Synthetic browser integration; no real shops/orders or network requests."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
LIST="""<!doctype html><meta charset=utf-8><h1>Testovací administrace</h1>
<table><tr><td><a href="/admin/objednavky-detail/?id=3">DEMO-003</a></td></tr>
<tr><td><a href="/admin/objednavky-detail/?id=4">DEMO-004</a></td></tr>
<tr><td><a href="/admin/objednavky-detail/?id=5">DEMO-005</a></td></tr>
<tr><td><a href="/admin/objednavky-detail/?id=6">DEMO-006</a></td></tr>
<tr><td><a href="/admin/objednavky-detail/?id=7">DEMO-007</a></td></tr>
<tr><td><a href="/admin/objednavky-detail/?id=8">DEMO-008</a></td></tr></table>"""
DETAIL="""<!doctype html><meta charset=utf-8><h1>DEMO-003</h1>
<table id="products"><tr><td><a href="/admin/objednavky-detail/?id=4">Produkt-123</a></td><td>1 500 Kč</td></tr>
<tr><td><a href="/admin/objednavky-detail/?id=5">Platba-ABC</a></td><td>Dobírka</td></tr></table>
<input name="email" value="demo@example.invalid">"""

def route(r):
    from urllib.parse import urlparse
    p=urlparse(r.request.url).path
    if p.startswith("/extension/"):
        file=(ROOT/p.lstrip("/")).resolve()
        if file.is_file() and (ROOT/"extension").resolve() in file.parents:
            types={".js":"application/javascript",".html":"text/html",".css":"text/css"}
            return r.fulfill(status=200,content_type=types[file.suffix]+"; charset=utf-8",body=file.read_bytes())
    if p.startswith("/admin/"):
        return r.fulfill(status=200,content_type="text/html; charset=utf-8",body=DETAIL if "detail" in p else LIST)
    r.fulfill(status=404,body="Not found")

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    context=browser.new_context(viewport={"width":1280,"height":800},
                                permissions=["clipboard-read","clipboard-write"])
    context.route("https://example.invalid/**",route)
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    # Mock browser messaging only; message generation is the real module.
    page.add_init_script("""Object.defineProperty(window,'chrome',{value:{runtime:{sendMessage:async msg=>{
      const info={count:window.emptyHistory?0:6,lastSync:Date.now(),isStale:!!window.staleHistory,rulesConfigured:!window.noRules};
      if(msg.type==='summary')return info;
      if(msg.type==='batch')return {info,result:{'id:3':{level:window.noRules?'review':'high',count:2,strong:window.noRules?0:2},'id:4':{level:'clear',count:0,sufficient:true},'id:5':{level:'clear',count:0,sufficient:false},'id:6':{level:'review',count:1,sufficient:true},'id:7':{level:'clear',count:1,sufficient:true}}};
      if(msg.type==='order'&&msg.id==='3')return {found:true,info,code:'DEMO-003',id:'3',customerName:'Test',total:1500,currency:'CZK',assessment:{level:'high',count:2,strong:2,successful:0,matches:[{id:'1',code:'DEMO-001',status:'Nevyzvednuto',confidence:'strong',reasons:['Stejný e-mail'],notes:['Poznámka: nepřevzatá zásilka']},{id:'2',code:'DEMO-002',status:'Nevyzvednuto',confidence:'strong',reasons:['Stejný telefon']}]}};
      if(msg.type==='message'){const m=await import('/extension/core/messages.js');try{return m.prepareMessage(msg.input)}catch(e){return {error:e.message}}}
      if(msg.type==='order')return {found:false,info};
      return {ok:true};
    }}},configurable:true})""")
    def load(path):
        page.goto("https://example.invalid"+path)
        page.add_style_tag(path=str(ROOT/"extension/panel.css"))
        page.add_script_tag(path=str(ROOT/"extension/panel.js"))
    # Both legacy and standard Shoptet order-list routes, with pagination parameters.
    for path in ("/admin/objednavky/", "/admin/prehled-objednavek/?page=2"):
        load(path)
        page.get_by_text("Vyšší riziko",exact=True).wait_for()
        assert page.locator(".orc-order-badge").count()==6
        assert page.locator("tr").nth(1).locator(".orc-clear").inner_text()=="Bez zjištěných shod"
        assert page.locator("tr").nth(2).locator(".orc-unknown").inner_text()=="Nedostatek údajů"
        assert page.locator("tr").nth(3).locator(".orc-review").inner_text()=="Prověřit"
        assert page.locator("tr").nth(4).locator(".orc-clear").inner_text()=="Bez rizikových shod"
        assert page.locator("tr").nth(5).locator(".orc-unknown").inner_text()=="Čeká na export"
    page.locator(".orc-order-badge").first.click()
    assert page.locator("#orc-panel .orc-pill").inner_text()=="Vyšší riziko"
    assert page.get_by_text("DEMO-001").is_visible()
    page.evaluate("window.noRules=true; document.body.append(document.createElement('span'));")
    page.get_by_text("Shody bez varování",exact=True).wait_for()
    assert page.locator("tr").nth(1).locator(".orc-unknown").inner_text()=="Bez zjištěných shod"
    assert page.locator("tr").nth(2).locator(".orc-unknown").inner_text()=="Nedostatek údajů"
    assert page.locator("tr").nth(3).locator(".orc-review").inner_text()=="Prověřit"
    assert page.locator(".orc-order-badge.orc-clear").count()==0
    assert page.locator(".orc-order-badge").count()==6
    assert page.locator("#orc-panel .orc-meta").first.inner_text().count("Nastavte stav nevyzvednutých zásilek.")==1
    assert page.locator(".orc-order-badge").filter(has_text="Nastavit stavy").count()==0
    assert page.locator(".orc-order-badge").filter(has_text="Nedostatek údajů").count()==1
    # Truly stale or empty history is still insufficient.
    for flag in ("staleHistory","emptyHistory"):
        page.evaluate(f"window.{flag}=true; document.body.append(document.createElement('span'));")
        page.wait_for_function("document.querySelectorAll('tr')[1].querySelector('.orc-order-badge').textContent==='Nedostatek údajů'")
        page.evaluate(f"window.{flag}=false; document.body.append(document.createElement('span'));")
        page.get_by_text("Shody bez varování",exact=True).wait_for()
    load("/admin/objednavky-detail/?id=3")
    assert page.locator("#orc-panel .orc-pill").inner_text()=="Vyšší riziko"
    assert page.locator(".orc-order-badge").count()==0
    assert page.get_by_text("DEMO-001").get_attribute("href")=="/admin/objednavky-detail/?id=1"
    assert page.get_by_text("Poznámka: nepřevzatá zásilka").is_visible()
    page.evaluate("document.querySelector('#products').append(document.createElement('tr'))")
    page.wait_for_timeout(500)
    assert page.locator("#products .orc-order-badge").count()==0
    assert page.locator("#orc-panel .orc-pill").count()==1
    page.get_by_role("button",name="Připravit zprávu",exact=True).click()
    composer=page.locator(".orc-composer")
    composer.get_by_label("Důvod",exact=True).select_option("uncollected")
    assert composer.get_by_label("Záloha (%)",exact=True).input_value()=="10"
    composer.get_by_role("button",name="Vytvořit text").click()
    out=composer.get_by_label("Text zprávy")
    page.wait_for_function("document.querySelector('.orc-composer textarea').value.includes('150 Kč')")
    assert "DEMO-003" in out.input_value()
    composer.get_by_label("Typ zprávy").select_option("sms")
    composer.get_by_role("button",name="Vytvořit text").click()
    page.wait_for_function("document.querySelector('.orc-composer textarea').value.includes('Děkujeme.')")
    out.fill("Upravená testovací zpráva.")
    composer.get_by_role("button",name="Kopírovat text").click()
    composer.get_by_text("Text zkopírován.").wait_for()
    assert page.evaluate("navigator.clipboard.readText()")=="Upravená testovací zpráva."
    composer.get_by_role("button",name="Zavřít").click()
    page.locator(".orc-head").click()
    assert not page.locator(".orc-body").is_visible()
    page.locator(".orc-head").click()
    assert page.locator(".orc-body").is_visible()
    page.set_viewport_size({"width":390,"height":844})
    assert page.locator("#orc-panel").bounding_box()["width"]<=390
    assert not errors,errors
    print("PASS both synthetic order-list routes, neutral incomplete-status badges, stale/empty history, no product badges, clickable lookup, messages and mobile",flush=True)
    context.close()

    # Real IDB and real worker logic in a synthetic origin. Only Chrome APIs/transport mocked.
    context=browser.new_context()
    context.route("https://example.invalid/**",route)
    page=context.new_page();errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.add_init_script("""(() => {
      if(!localStorage.getItem('seeded')){
        localStorage.setItem('seeded','1');
        localStorage.setItem('legacy',JSON.stringify({config:{adminOrigin:'https://example.invalid',exportUrl:'',historyDays:180,minutes:5,rules:{uncollected:['Nevyzvednuto'],cancelled:['Storno'],successful:['Doručeno']}},
          orders:[{id:'legacy',code:'OLD',at:Date.now(),status:'Nova',name:'test',email:'old@example.invalid',phone:'',billing:{},shipping:{}}],cursor:null,lastSync:Date.now(),issue:'',version:7}));
      }
      let handler,loaded;const event=()=>({addListener:()=>{}});let registered=[];
      window.ask=async(msg,admin=false)=>{
        loaded??=import('/extension/worker.js');await loaded;
        return new Promise(resolve=>handler(msg,{url:admin?'https://example.invalid/admin/objednavky/':'chrome-extension://test/settings.html'},resolve));
      };
      Object.defineProperty(window,'chrome',{value:{
        storage:{local:{get:async k=>({[k]:JSON.parse(localStorage.getItem('legacy'))}),remove:async()=>localStorage.removeItem('legacy'),setAccessLevel:async()=>{}}},
        permissions:{contains:async()=>true,request:async()=>true,remove:async()=>true},
        scripting:{getRegisteredContentScripts:async()=>registered,unregisterContentScripts:async()=>{registered=[]},registerContentScripts:async r=>{registered=r}},
        alarms:{clear:async()=>{},get:async()=>null,create:async()=>{},onAlarm:event()},
        runtime:{getURL:()=> 'chrome-extension://test/',onInstalled:event(),onStartup:event(),onMessage:{addListener:fn=>{handler=fn}},openOptionsPage:async()=>{},sendMessage:msg=>ask(msg)},
        action:{onClicked:event()}
      },configurable:true});
    })()""")
    page.goto("https://example.invalid/extension/settings.html")
    page.wait_for_function("document.getElementById('stats').textContent.startsWith('1 objednávek ·')")
    assert page.evaluate("localStorage.getItem('legacy')===null")
    assert page.locator("#period").input_value()=="180"
    page.locator("#period").select_option("all")
    page.locator("#template-reason").select_option("deposit")
    page.locator("#template-text").fill("{{greeting}} Testovací záloha {{deposit}}.")
    page.get_by_role("button",name="Připojit a uložit").click()
    page.get_by_text("Uloženo.",exact=False).wait_for()
    result=page.evaluate("""async()=>{
      const rows=Array.from({length:50000},(_,i)=>`${i+1},T${i+1},2012-01-01,Nova,u${i+1}@example.invalid`).join('\\n');
      return ask({type:'import',csv:'id,code,date,statusName,email\\n'+rows})
    }""")
    assert result=={"ok":True,"count":50001},result
    page.reload()
    page.get_by_text("50001 objednávek",exact=False).wait_for()
    assert page.locator("#period").input_value()=="all"
    now=page.evaluate("ask({type:'order',id:'50000'},true)")
    assert now["found"] and now["code"]=="T50000",now
    assert page.evaluate("ask({type:'order',id:'legacy'},true)")["found"]
    result=page.evaluate("ask({type:'import',csv:'id,code,date,statusName,email\\n50000,T50000,2012-01-01,Doručeno,u50000@example.invalid'})")
    assert result["count"]==50001
    message=page.evaluate("ask({type:'message',input:{reason:'deposit',percent:10,total:1500,currency:'CZK'}},true)")
    assert "Testovací záloha 10 % (150 Kč)" in message["text"]
    page.locator("#period").select_option("3650")
    page.get_by_role("button",name="Připojit a uložit").click()
    page.wait_for_function("document.getElementById('stats').textContent.startsWith('1 objednávek ·')")
    assert not page.evaluate("ask({type:'order',id:'50000'},true)")["found"]
    page.once("dialog",lambda d:d.accept())
    page.get_by_role("button",name="Odpojit a vymazat data").click()
    page.get_by_text("Data odstraněna.").wait_for()
    page.reload()
    page.wait_for_function("document.getElementById('stats').textContent.startsWith('0 objednávek ·')")
    assert not errors,errors
    print("PASS real IndexedDB migration, 50,000 synthetic orders, reload, indexed lookup, dedup/update, custom templates, retention and deletion",flush=True)
    browser.close()
