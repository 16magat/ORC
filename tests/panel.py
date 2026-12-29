"""Browser UI integration on a synthetic administration page. No real orders."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    page=browser.new_page(viewport={"width":1280,"height":800})
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    # Mock only the extension messaging transport (core is separately unit tested).
    page.add_init_script("""window.chrome={runtime:{sendMessage:async msg=>{
      const info={count:4,lastSync:Date.now(),isStale:false,rulesConfigured:true};
      if(msg.type==='summary')return info;
      if(msg.type==='batch')return {info,result:{'id:3':{level:'high'},'id:4':{level:'clear'}}};
      if(msg.type==='order'&&msg.id==='3')return {found:true,info,code:'DEMO-003',id:'3',assessment:{level:'high',count:2,strong:2,successful:0,matches:[{id:'1',code:'DEMO-001',status:'Nevyzvednuto',confidence:'strong',reasons:['Stejný e-mail']},{id:'2',code:'DEMO-002',status:'Nevyzvednuto',confidence:'strong',reasons:['Stejný telefon']}]}};
      if(msg.type==='order')return {found:false,info};
      return {ok:true};
    }}}""")
    page.route("https://example.invalid/**",lambda r:r.fulfill(status=200,content_type="text/html",body="""<!doctype html><meta charset=utf-8><h1>Testovací administrace</h1><table><tr><td><a href="/admin/objednavky-detail/?id=3">DEMO-003</a></td></tr><tr><td><a href="/admin/objednavky-detail/?id=4">DEMO-004</a></td></tr></table><input name="email" value="demo@example.invalid">"""))
    def load(path):
        page.goto("https://example.invalid"+path)
        page.add_style_tag(path=str(ROOT/"extension/panel.css"))
        page.add_script_tag(path=str(ROOT/"extension/panel.js"))
    load("/admin/objednavky/")
    assert page.get_by_text("Vyšší riziko").is_visible()
    assert page.get_by_text("Bez nálezu").is_visible()
    load("/admin/objednavky-detail/?id=3")
    assert page.locator("#orc-panel .orc-pill").inner_text()=="Vyšší riziko"
    assert page.get_by_text("DEMO-001").is_visible()
    assert page.get_by_text("DEMO-002").is_visible()
    assert page.get_by_text("DEMO-001").get_attribute("href")=="/admin/objednavky-detail/?id=1"
    page.locator(".orc-head").click()
    assert not page.locator(".orc-body").is_visible()
    page.locator(".orc-head").click()
    assert page.locator(".orc-body").is_visible()
    assert not errors,errors
    print("PASS synthetic admin list badges, detail panel, history links, collapse")
    browser.close()
