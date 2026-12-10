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
        assert page.locator(".hub-quick").first.evaluate("(el)=>getComputedStyle(el).transitionProperty")!="all"
        page.evaluate("MOPTheme.setPreference('dark')")
        expect(page.locator("html")).to_have_attribute("data-theme","dark")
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
        assert page.evaluate("QA_CALLS.filter(c=>c.method==='insert').length")==1
        page.locator('[data-mop-route="history"]').click()
        expect(page.locator("#historyCount")).to_contain_text("de 37")
        page.locator("#historyNext").click()
        expect(page.locator("#historyCount")).to_contain_text("16")
        page.locator("#statusFilter").select_option("enviado")
        expect(page.locator("#historyCount")).to_contain_text("de 9")
        page.locator("#historySearch").fill("nothing")
        expect(page.locator("#historyEmpty")).to_be_visible()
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
                if width<640:
                    page.locator(".mop-nav__toggle").click()
                    expect(page.locator(".mop-nav__panel")).to_be_visible()
                    page.keyboard.press("Escape")
                    expect(page.locator(".mop-nav__panel")).to_be_hidden()
            assert not err, (width,err)
            c.close()
            c,page,err=new_page(browser,width)
            for path,selector in [("index.html","#loginForm"),("primeiro-acesso.html?modo=recuperar","#firstAccessForm")]:
                page.goto(BASE+path)
                expect(page.locator(selector)).to_be_visible()
                check_width(page)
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
            duration=page.locator("#franchiseOptions").evaluate("(el)=>getComputedStyle(el).animationDuration")
            if motion=="reduce":
                assert all(float(x.strip().removesuffix("s"))<=.0001 for x in duration.split(",")),duration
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
        for width,height in [(1920,1080),(1366,768),(768,1024),(390,844)]:
            c,page,err=new_page(browser,width,"crm@credvix.com")
            page.set_viewport_size({"width":width,"height":height})
            page.goto(BASE+"app.html")
            expect(page.locator("#metricSent")).to_have_text("9")
            expect(page.locator('[data-mop-route="esforco"]')).to_have_count(1)
            page.goto(BASE+"esforco.html")
            expect(page.locator("#main")).to_be_visible()
            expect(page.locator("#matrixBody tr")).to_have_count(35)
            assert page.evaluate("pulseDemo.stores.reduce((n,s)=>n+s.consultants.length,0)")==106
            assert page.evaluate("pulseDemo.dates.length")==12
            assert page.evaluate("""() => pulseDemo.dates.every((_,k)=>pulseDemo.total.snapshots[k].every((v,i)=>v===pulseDemo.stores.reduce((n,s)=>n+s.snapshots[k][i],0)&&pulseDemo.stores.every(s=>s.snapshots[k][i]===s.consultants.reduce((n,c)=>n+c.snapshots[k][i],0))))""")
            page.locator("#query").fill("D007")
            expect(page.locator("#matrixBody tr")).to_have_count(1)
            expect(page.locator("#detailIntro")).to_contain_text("Loja 07")
            page.locator("#monthMode").click()
            expect(page.locator("#monthMode")).to_have_attribute("aria-pressed","true")
            page.locator("#scenario").select_option("error")
            expect(page.locator("#notice")).to_be_visible()
            page.locator("#scenario").select_option("empty")
            expect(page.locator("#dashboard")).to_be_hidden()
            page.locator("#scenario").select_option("ok")
            expect(page.locator("#dashboard")).to_be_visible()
            page.locator("#theme").click()
            expect(page.locator("html")).to_have_attribute("data-theme","dark")
            page.reload()
            expect(page.locator("#main")).to_be_visible()
            expect(page.locator("html")).to_have_attribute("data-theme","dark")
            check_width(page)
            assert not err,err
            assert page.evaluate("QA_CALLS.length")==0
            c.close()
            print("PASS PULSE demo, totals, filters, state, theme and viewport:",width,height)
        for email in [None,"operador@example.invalid","rh@credvix.com"]:
            c,page,err=new_page(browser,1440,email)
            page.goto(BASE+"esforco.html")
            expect(page.locator("#pulseAccess h1")).to_have_text("Acesso à homologação")
            expect(page.locator("#main")).to_be_hidden()
            assert not err,err
            c.close()
        print("PASS PULSE denied access (mock; presentation only)")
        for width,height in [(1920,1080),(1366,768),(768,1024),(390,844)]:
            c,page,err=new_page(browser,width,"crm@credvix.com")
            page.set_viewport_size({"width":width,"height":height})
            page.goto(BASE+"esforco-live.html")
            expect(page.locator("#dashboard")).to_be_visible()
            expect(page.locator("#strip .value").first).to_have_text("300")
            expect(page.locator("#matrixBody tr")).to_have_count(1)
            expect(page.locator("#detailIntro")).to_contain_text("Loja fictícia <script>")
            expect(page.locator("#consultBody img")).to_have_count(0)
            assert page.locator('link[href*="family=Montserrat"]').count()==1
            for selector in ["body","h1",".metric .value","#query","#signalFilter","#refresh","#matrixBody th","#matrixBody td","#consultBody th","#consultBody td",".footer"]:
                assert page.locator(selector).first.evaluate("(el)=>getComputedStyle(el).fontFamily.split(',')[0].replaceAll(String.fromCharCode(34),'').trim()")=="Montserrat", selector
            # Simulate a tall consultant inspector and 35 store rows without changing data.
            geometry=page.evaluate("""() => {
                const inspector=document.querySelector('.inspector');
                const body=document.querySelector('#matrixBody');
                const old=inspector.style.minHeight;
                const clones=Array.from({length:34},()=>body.firstElementChild.cloneNode(true));
                inspector.style.minHeight='1050px';
                body.append(...clones);
                const panel=document.querySelector('[aria-labelledby="matrix-title"]');
                const sc=panel.querySelector('.scroll');
                const result={left:panel.getBoundingClientRect().bottom,right:inspector.getBoundingClientRect().bottom,height:sc.clientHeight,content:sc.scrollHeight,max:getComputedStyle(sc).maxHeight};
                clones.forEach(el=>el.remove());
                inspector.style.minHeight=old;
                return result;
            }""")
            if width>=1024:
                assert abs(geometry["left"]-geometry["right"])<=2, geometry
                assert geometry["height"]>600 and geometry["max"]=="none", geometry
            else:
                assert geometry["max"]==("430px" if width<640 else "480px"), geometry
            print("PASS PULSE matrix height alignment",width,geometry)
            page.locator("#windowMode").click()
            expect(page.locator("#strip .value").first).to_have_text("100")
            page.locator('[data-window="1"]').click()
            expect(page.locator("#windowMode")).to_be_disabled()
            expect(page.locator("#strip .value").first).to_have_text("200")
            page.locator('[data-window="2"]').click()
            page.locator("#query").fill("none")
            expect(page.locator("#strip .value").first).to_have_text("—")
            page.locator("#clear").click()
            page.evaluate("sessionStorage.setItem('qa-pulse-error','offline')")
            page.locator("#refresh").click()
            expect(page.locator("#notice")).to_contain_text("Falha")
            expect(page.locator("#strip .value").first).to_have_text("300")
            check_width(page)
            page.evaluate("sessionStorage.setItem('qa-pulse-error','42501')")
            page.locator("#refresh").click()
            expect(page.locator("#main")).to_be_hidden()
            expect(page.locator("#consultBody")).to_have_text("")
            assert not err,err
            c.close()
            print("PASS official PULSE mock, escaped strings, period boundaries, errors, viewport",width)
        for email in [None,"operador@example.invalid","rh@credvix.com","pulse-sync@example.invalid"]:
            c,page,err=new_page(browser,1440,email)
            page.goto(BASE+"esforco-live.html")
            expect(page.locator("#pulseAccess h1")).to_have_text("Acesso ao PULSE")
            expect(page.locator("#main")).to_be_hidden()
            assert not err,err
            c.close()
        browser.close()

try:
    run()
finally:
    server.shutdown()
