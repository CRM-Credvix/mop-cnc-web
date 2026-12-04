"""Isolated browser smoke tests. All external requests are blocked; Supabase is simulated."""
import functools
import pathlib
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parents[1]
MOCK = (ROOT / "tests" / "hub-supabase-mock.js").read_text(encoding="utf-8")
server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{server.server_port}/"

def new_page(browser, width=1440, email=None, motion="reduce"):
    context = browser.new_context(viewport={"width":width,"height":900}, reduced_motion=motion)
    def handle(route):
        url = route.request.url
        if url.startswith(BASE):
            route.continue_()
        elif "cdn.jsdelivr.net/npm/@supabase/supabase-js" in url:
            route.fulfill(status=200, content_type="application/javascript", body=MOCK)
        elif "fonts.googleapis.com" in url:
            route.fulfill(status=200,content_type="text/css",body="")
        else:
            route.abort()
    context.route("**/*", handle)
    if email:
        context.add_init_script("if(!sessionStorage.getItem('qa-user'))sessionStorage.setItem('qa-user',"+repr(email)+");")
    page = context.new_page()
    errors=[]
    page.on("pageerror", lambda e: errors.append(str(e)))
    return context,page,errors

def check_width(page):
    size=page.evaluate("({scroll:document.documentElement.scrollWidth,width:innerWidth})")
    assert size["scroll"]<=size["width"]+1, size

def check_targets(page):
    sizes=page.locator(".theme-choice,.mop-nav__toggle,.table-action,.cvx-table-scroll button,.dna-table button").evaluate_all("""els=>els.filter(e=>e.getClientRects().length).map(e=>({label:e.getAttribute('aria-label')||e.textContent.trim(),width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}))""")
    assert all(s["width"]>=43.9 and s["height"]>=43.9 for s in sizes), sizes

def check_motion_tokens(page):
    actual=page.evaluate("""()=>Object.fromEntries(['fast','normal','enter','exit'].map(k=>[k,getComputedStyle(document.documentElement).getPropertyValue('--cvx-duration-'+k).trim()]))""")
    assert actual=={"fast":"150ms","normal":"240ms","enter":"300ms","exit":"200ms"},actual

def run():
    with sync_playwright() as p:
        browser=p.chromium.launch()
        c,page,err=new_page(browser,motion="no-preference")
        page.goto(BASE+"index.html")
        page.locator("#loginUser").fill("operador@example.invalid")
        page.locator("#loginPass").fill("wrong")
        page.evaluate("""() => {
            const auth=MOP_SUPABASE.auth,signIn=auth.signInWithPassword.bind(auth);
            auth.signInWithPassword=async (...args)=>{await new Promise(r=>setTimeout(r,650));return signIn(...args);};
        }""")
        page.locator("#togglePass").click()
        expect(page.locator("#loginPass")).to_have_attribute("type","text")
        page.locator("#loginForm button[type=submit]").click()
        expect(page.locator("#loginForm")).to_have_attribute("aria-busy","true")
        assert page.locator("#loginForm button[type=submit]").evaluate("(el)=>getComputedStyle(el,'::after').animationName")=="hub-motion-spin"
        expect(page.locator("#loginError")).to_be_visible()
        expect(page.locator("#loginForm")).not_to_have_attribute("aria-busy","true")
        page.locator("#loginPass").fill("synthetic-test-password")
        page.locator("#loginForm button[type=submit]").click()
        expect(page.locator("#metricSent")).to_have_text("9")
        expect(page.locator("[data-hub-admin]").first).to_be_hidden()
        assert page.locator("#hubChart > span").count()==4
        assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--hub-motion-page').trim()")=="300ms"
        assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--hub-motion-ease').replace(/\\s/g,'')")=="cubic-bezier(0.22,1,0.36,1)"
        assert page.locator(".hub-quick").first.evaluate("(el)=>getComputedStyle(el).transitionProperty")!="all"
        page.evaluate("MOPTheme.setPreference('dark')")
        expect(page.locator("html")).to_have_attribute("data-theme","dark")
        expect(page.locator("html")).to_have_class("hub-theme-changing")
        page.evaluate("MOPTheme.setPreference('light')")
        page.locator('[data-mop-route="app"]').click()
        page.locator("#franchiseSearch").fill("12345")
        page.locator("#franchiseSearch").press("ArrowDown")
        page.keyboard.press("Enter")
        expect(page.locator("#franchiseCode")).to_have_value("12345")
        page.locator("#whatsapp").fill("(27) 99999-9999")
        page.locator("#requestForm button[type=submit]").click()
        expect(page.locator("#requestFeedback")).to_contain_text("#99")
        expect(page.locator(".hub-toast")).to_be_visible()
        # Replacing a notice crossfades instead of cutting it off.
        page.locator("#requestFeedback").evaluate("(el)=>{el.textContent='Aviso de teste de transição';}")
        expect(page.locator(".hub-toast:not(.hub-toast-leaving)")).to_contain_text("Aviso de teste de transição")
        expect(page.locator(".hub-toast.hub-toast-leaving")).to_have_count(1)
        expect(page.locator(".hub-toast.hub-toast-leaving")).to_have_count(0)
        page.locator(".hub-toast:not(.hub-toast-leaving) button").click()
        expect(page.locator(".hub-toast")).to_have_count(0)
        assert page.evaluate("QA_CALLS.filter(c=>c.method==='insert').length")==1
        page.locator('[data-mop-route="history"]').click()
        expect(page.locator("html")).to_have_class(__import__("re").compile("hub-route-changing"))
        expect(page.locator("#historyCount")).to_contain_text("de 37")
        expect(page.locator("main.content")).to_have_class(__import__("re").compile("hub-motion-managed"))
        stable_height=page.locator(".table-wrap").evaluate("(el)=>el.getBoundingClientRect().height")
        page.locator("#historyNext").click()
        expect(page.locator("#historyCount")).to_contain_text("16")
        page.locator("#statusFilter").select_option("enviado")
        expect(page.locator("#historyCount")).to_contain_text("de 9")
        page.locator("#historySearch").fill("nothing")
        expect(page.locator("#historyEmpty")).to_be_visible()
        assert abs(page.locator(".table-wrap").evaluate("(el)=>el.getBoundingClientRect().height")-stable_height)<1
        page.locator("#clearFilters").click()
        page.locator("#historyFrom").fill("2026-11-30")
        expect(page.locator("#historyCount")).to_contain_text("de 1")
        page.locator("#clearFilters").click()
        page.locator("#historyOrder").select_option("asc")
        page.locator("#historyTableBody .table-action").first.click()
        expect(page.locator("#detailId")).not_to_have_text("—")
        page.locator("#logoutButton").click()
        expect(page.locator("#loginForm")).to_be_visible()
        assert not err, err
        c.close()
        print("PASS login, navigation, request, filters, pagination, detail and logout (mock)")
        for width in [320,390,768,1024,1440]:
            c,page,err=new_page(browser,width,"crm@credvix.com")
            for path,selector in [("app.html","#metricSent"),("historico.html","#historyCount"),("cadastro-colaboradores.html","#cadastroShell"),("perfis-dna.html","#dnaShell")]:
                page.goto(BASE+path)
                expect(page.locator(selector)).to_be_visible()
                if path=="app.html": expect(page.locator(selector)).to_have_text("9")
                if path=="historico.html": expect(page.locator(selector)).to_contain_text("de 36")
                for theme in ["light","dark","system"]:
                    page.evaluate("(theme)=>MOPTheme.setPreference(theme)",theme)
                    check_width(page)
                    check_targets(page)
                check_motion_tokens(page)
                if path=="historico.html":
                    region=page.get_by_role("region",name="Histórico de emissões, tabela rolável")
                    region.focus()
                    expect(region).to_be_focused()
                    assert region.evaluate("(el)=>getComputedStyle(el).outlineStyle")!="none"
                if width<640:
                    page.locator(".mop-nav__toggle").click()
                    expect(page.locator(".mop-nav__panel")).to_be_visible()
                    page.keyboard.press("Escape")
                    expect(page.locator(".mop-nav__panel")).to_be_hidden()
                    expect(page.locator(".mop-nav__toggle")).to_be_focused()
            assert not err, (width,err)
            c.close()
            c,page,err=new_page(browser,width)
            for path,selector in [("index.html","#loginForm"),("primeiro-acesso.html?modo=recuperar","#firstAccessForm")]:
                page.goto(BASE+path)
                expect(page.locator(selector)).to_be_visible()
                check_width(page)
                check_targets(page)
            assert not err, err
            c.close()
            print("PASS viewport",width)
        c,page,err=new_page(browser,1440,"rh@credvix.com")
        page.goto(BASE+"app.html")
        expect(page.locator("#cadastroShell")).to_be_visible()
        expect(page.locator('[data-tab="solicitacao"]')).to_be_hidden()
        expect(page.locator('[data-mop-route="overview"]')).to_have_count(0)
        assert not err,err
        c.close()
        print("PASS RH read-only navigation (mock)")
        for motion in ["no-preference","reduce"]:
            c,page,err=new_page(browser,390,"crm@credvix.com",motion=motion)
            page.goto(BASE+"app.html")
            expect(page.locator("#metricSent")).to_have_text("9")
            page.locator(".mop-nav__toggle").click()
            expect(page.locator(".mop-nav__panel")).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.locator(".mop-nav__panel")).to_be_hidden()
            page.locator("#franchiseSearch").scroll_into_view_if_needed()
            page.locator("#franchiseSearch").fill("12345")
            expect(page.locator("#franchiseOptions")).to_be_visible()
            duration=page.locator("#franchiseOptions").evaluate("(el)=>getComputedStyle(el).transitionDuration")
            if motion=="reduce":
                assert all(float(x.strip().removesuffix("s"))<=.0001 for x in duration.split(",")),duration
                button_duration=page.locator(".button").first.evaluate("(el)=>getComputedStyle(el).transitionDuration")
                assert all(float(x.strip().removesuffix("s"))<=.0001 for x in button_duration.split(",")),button_duration
            else:
                assert any(.15<=float(x.strip().removesuffix("s"))<=.3 for x in duration.split(",")),duration
            page.locator("#franchiseSearch").press("Escape")
            expect(page.locator("#franchiseOptions")).to_be_hidden()
            page.goto(BASE+"cadastro-colaboradores.html")
            expect(page.locator("#cadastroShell")).to_be_visible()
            page.locator('[data-tab="acompanhamento"]').click()
            expect(page.locator('[data-view="acompanhamento"]')).to_be_visible()
            page.locator("#comprovanteModal").evaluate("(el)=>el.showModal()")
            expect(page.locator("#comprovanteModal")).to_be_visible()
            page.locator("#comprovanteFechar").click()
            expect(page.locator("#comprovanteModal")).to_be_hidden()
            page.goto(BASE+"perfis-dna.html")
            expect(page.locator("#dnaShell")).to_be_visible()
            page.locator('[data-dna-tab="acompanhamento"]').click()
            expect(page.locator('[data-stage="acompanhamento"]')).to_be_visible()
            check_width(page)
            assert not err,(motion,err)
            c.close()
            print("PASS drawer, dropdown, modal, tabs and motion preference:",motion)
        browser.close()

try:
    run()
finally:
    server.shutdown()
