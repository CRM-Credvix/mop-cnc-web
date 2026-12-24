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
            expect(page.locator("#requestForm")).to_be_hidden()
            page.locator(".welcome a").click()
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
        # Temporal integration: mock exact period only; never use commercial fixtures.
        for width in [390,1440]:
            c,page,err=new_page(browser,width,"crm@credvix.com")
            page.goto(BASE+"esforco-live.html")
            expect(page.locator("#strip .value").first).to_have_text("300")
            page.evaluate("""() => {
                const base=MOP_SUPABASE.from.bind(MOP_SUPABASE);
                const rows=[
                    ['TOTAL_GERAL','','TOTAL GERAL','',25,20,15,2,1,3,'09/12/2026','09/12/2026','09/12/2026 09:01:00'],
                    ['LOJA','53744','Loja teste <script>','',25,20,15,2,1,3,'09/12/2026','09/12/2026','09/12/2026 09:01:00'],
                    ['CONSULTOR','53744','Loja teste <script>','Consultor <img>',25,20,15,2,1,3,'09/12/2026','09/12/2026','09/12/2026 09:01:00']
                ];
                const payload={schema_version:1,source:'SCREEN_CRAB_DAILY',run_id:'a'.repeat(32),kind:'DAY',start_date:'2026-12-09',end_date:'2026-12-09',scope_size:35,observed_store_codes:['53744'],missing_store_codes:Array.from({length:34},(_,i)=>String(10000+i)),coverage_status:'PARTIAL_SCOPE',stores:1,consultants:1,row_count:3,total:[25,20,15,2,1,3],discrepancies:{},rows};
                MOP_SUPABASE.from=(table)=>{
                    if(table!=='pulse_temporal_latest')return base(table);
                    const filters={},q={select(){return this},eq(k,v){filters[k]=v;return this},async maybeSingle(){
                        if(filters.kind==='DAY'&&filters.start_date==='2026-12-09'&&filters.end_date==='2026-12-09')return {data:{run_id:payload.run_id,kind:'DAY',start_date:payload.start_date,end_date:payload.end_date,observed_until:'2026-12-09T12:01:00Z',payload},error:null};
                        if(filters.kind==='INTERVAL'&&filters.start_date==='2026-12-09'&&filters.end_date==='2026-12-10'){
                            const p={...payload,kind:'INTERVAL',run_id:'b'.repeat(32),end_date:'2026-12-10',total:[40,20,15,2,1,3],rows:rows.map(r=>{const a=[...r];a[4]=40;a[11]='10/12/2026';a[12]='10/12/2026 09:01:00';return a;})};
                            return {data:{run_id:p.run_id,kind:p.kind,start_date:p.start_date,end_date:p.end_date,observed_until:'2026-12-10T12:01:00Z',payload:p},error:null};
                        }
                        return {data:null,error:null};
                    }};return q;
                };
            }""")
            page.locator("#periodChoice").select_option("custom")
            page.locator("#periodStart").fill("2026-12-09")
            page.locator("#periodEnd").fill("2026-12-09")
            page.locator("#applyPeriod").click()
            expect(page.locator("#strip .value").first).to_have_text("25")
            expect(page.locator("#scope")).to_contain_text("1 / 35 lojas")
            expect(page.locator("#temporalStatus")).to_contain_text("Cobertura parcial")
            expect(page.locator("#pulsebar")).to_be_hidden()
            expect(page.locator("#windowMode")).to_be_disabled()
            expect(page.locator("#matrix-title")).to_have_text("Matriz do período")
            expect(page.locator("#consultBody img")).to_have_count(0)
            expect(page.locator("#matrixBody .cell").first).to_have_text("25")
            page.locator("#periodEnd").fill("2026-12-10")
            page.locator("#applyPeriod").click()
            expect(page.locator("#strip .value").first).to_have_text("40")
            expect(page.locator("#matrixBody .cell").first).to_have_text("40")
            page.locator("#periodStart").fill("2026-12-08")
            page.locator("#applyPeriod").click()
            expect(page.locator("#statebox")).to_contain_text("Período ainda não coletado")
            expect(page.locator("#dashboard")).to_be_hidden()
            expect(page.locator("#strip")).to_have_text("")
            page.locator("#periodChoice").select_option("month")
            expect(page.locator("#applyPeriod")).to_be_hidden()
            expect(page.locator("#strip .value").first).to_have_text("300")
            expect(page.locator("#matrix-title")).to_have_text("Matriz de ritmo")
            expect(page.locator("#pulsebar")).to_be_visible()
            check_width(page)
            assert not err,err
            c.close()
            print("PASS PULSE exact temporal dates, partial coverage, unavailable state and monthly return",width)
        for email in [None,"operador@example.invalid","rh@credvix.com","pulse-sync@example.invalid"]:
            c,page,err=new_page(browser,1440,email)
            page.goto(BASE+"esforco-live.html")
            expect(page.locator("#pulseAccess h1")).to_have_text("Acesso ao PULSE")
            expect(page.locator("#main")).to_be_hidden()
            assert not err,err
            c.close()
        for name in ['crm','operacional','gerencia','marielen','daiellysilva','mfernanda','rh','operador']:
            admin=name in ('crm','operacional')
            rf=admin or name=='gerencia'
            c,page,err=new_page(browser,1440,name+'@credvix.com')
            page.goto(BASE+'app.html')
            expect(page.locator('#cadastroShell' if name=='rh' else '#metricSent')).to_be_visible()
            routes=set(page.locator('[data-mop-route]').evaluate_all('els=>els.map(el=>el.dataset.mopRoute)'))
            expected={'overview','app','history','help'}
            if admin: expected.update(['cadastro','gestao'])
            if rf: expected.add('reconquista')
            if name!='operador': expected.add('esforco')
            if name=='rh': expected={'cadastro'}
            assert routes==expected,(name,routes,expected)
            page.locator('.rail-toggle').click()
            expect(page.locator('.rail-toggle')).to_have_attribute('aria-expanded','false')
            assert page.locator('.mop-nav').bounding_box()['width']<=80
            assert page.locator('.mop-nav__icon svg').evaluate_all(
                '(icons)=>icons.length>0 && icons.every(icon=>icon.getBBox().width>0)')
            page.reload()
            expect(page.locator('.rail-toggle')).to_have_attribute('aria-expanded','false')
            page.locator('.rail-toggle').click()
            paths=['reconquista.html']
            if name!='rh': paths+=['app.html#visao-geral','app.html#nova-solicitacao','app.html#ajuda','historico.html','pedido.html?id=1']
            if admin or name=='rh': paths+=['cadastro-colaboradores.html']
            if admin: paths+=['perfis-dna.html']
            if name=='crm': paths+=['senha.html']
            for path in paths:
                page.goto(BASE+path)
                if path.startswith('app.html'):
                    expect(page.locator('#'+path.split('#')[1])).to_be_visible()
                    expect(page.locator('#requestForm')).to_be_visible(visible=path.endswith('nova-solicitacao'))
                if path=='reconquista.html':
                    expect(page.locator('#private')).to_be_visible(visible=rf)
                    expect(page.locator('#publisher')).to_be_visible(visible=name=='crm')
                    if rf:
                        icons=page.locator('#rf .stats i svg')
                        expect(icons).to_have_count(3)
                        assert icons.evaluate_all('''els=>els.every(el=>{
                            const box=el.getBoundingClientRect(), tile=el.parentElement.getBoundingClientRect();
                            return el.getBBox().width>0 && box.width===22 && box.height===22
                              && tile.width===38 && tile.height===38
                              && Math.abs(box.x-tile.x-(tile.width-box.width)/2)<1
                              && Math.abs(box.y-tile.y-(tile.height-box.height)/2)<1;
                        })''')
                if path=='senha.html': expect(page.locator('#passwordForm')).to_be_visible()
                for w in [320,390,768,1024,1366,1440,1920]:
                    page.set_viewport_size({'width':w,'height':844})
                    for theme in ['light','dark','system']:
                        page.evaluate('(t)=>window.MOPTheme?.setPreference(t)',theme)
                        try: check_width(page)
                        except AssertionError as error: raise AssertionError((path,name,w,theme,error))
            assert not err,(name,err)
            c.close()
            print("PASS navigation and layouts",name)
        browser.close()

try:
    run()
finally:
    server.shutdown()
