"""RF5 browser regression using synthetic data, never customer data."""
import base64
import hashlib
import io
import json
from pathlib import Path
import zipfile
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
b=io.BytesIO()
with zipfile.ZipFile(b,'w') as z:z.writestr('fake.txt','test')
blob=b.getvalue()
sha=hashlib.sha256(blob).hexdigest()
batch='1'*20
def name(line,suffix,flag='n',h=sha):return f'rf_{batch}_{line:06}_{suffix}_2026-11-24_{flag}_{h}.zip'
one=name(8,'463');two=name(9,'564','a');three=name(10,'555',h='0'*64)
rows=[dict(objeto=one,ade='56789463',nome='CLIENTE FICTÍCIO ALFA',cpf='12345678909',situacao='validado'),dict(objeto=two,ade='12345564',nome=None,cpf=None,situacao='revisao')]
files=[dict(name=n,created_at='2026-11-24T00:00:00Z') for n in [one,two,three]]
mock=f"""
window.FILES={json.dumps(files)};window.META={json.dumps(rows)};
window.BYTES=Uint8Array.from(atob('{base64.b64encode(blob).decode()}'),c=>c.charCodeAt(0));
window.downloadFallback=false;window.signedCalls=[];window.metaError=false;
window.MOP_SHELL={{setUser(){{}}}};
window.MOP_SUPABASE={{
 storage:{{from:()=>({{
 list:async(_p,o)=>({{data:FILES.slice(o.offset,o.offset+o.limit)}}),
 download:async(n)=>window.downloadFallback?({{error:{{}}}}):({{data:new Blob([BYTES])}}),
 createSignedUrl:async(n,t)=>{{signedCalls.push([n,t]);return {{data:{{signedUrl:'https://site.test/signed'}}}}}}
 }})}},
 auth:{{getUser:async()=>({{data:{{user:{{id:'mock'}}}}}}),onAuthStateChange:cb=>window.authCallback=cb}},
 from:table=>({{select:()=>table==='rf_acessos'?{{maybeSingle:async()=>({{data:{{publicar:false}}}})}}:{{order:()=>({{range:async(s,e)=>window.metaError?{{error:{{message:'test'}}}}:{{data:META.slice(s,e+1)}}}})}}}})
}};
"""
html=(ROOT/'reconquista.html').read_text()
# Load just RF page and local styles without external scripts; simulate existing authenticated shell.
import re
html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S)
html=re.sub(r'<link\b[^>]*>','',html)
html=html.replace('</head>','<style>'+''.join((ROOT/'css'/name).read_text() for name in ['tokens.css','reconquista.css'] if (ROOT/'css'/name).exists())+'</style></head>')
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True)
    page.route('https://site.test/',lambda r:r.fulfill(status=200,content_type='text/html',body=html))
    page.route('https://site.test/signed',lambda r:r.fulfill(status=200,content_type='application/zip',body=blob))
    page.goto('https://site.test/')
    page.add_script_tag(content=mock);page.add_script_tag(path=ROOT/'js/reconquista.js')
    page.locator('#rows tr').first.wait_for()
    assert page.locator('#rows tr').count()==3
    assert page.locator('#rows').inner_text().find('123.456.789-09')>=0
    for q in ['ficticio alfa','123.456','123456','89463']:
        page.locator('#query').fill(q)
        assert page.locator('#rows tr').count()==1,q
        assert page.locator('#rows tr').inner_text().find('CLIENTE FICTÍCIO')>=0
    page.locator('#query').fill('564');assert page.locator('#rows tr').count()==1
    assert 'Revisão necessária' in page.locator('#rows').inner_text()
    assert 'Aviso de ADE' in page.locator('#rows').inner_text()
    page.locator('#query').fill('sem correspondencia');assert page.locator('#empty').is_visible()
    page.locator('#clear').click()
    assert page.locator('#publisher').is_hidden()
    with page.expect_download() as d:page.locator('#rows tr').first.locator('button').click()
    assert Path(d.value.path()).read_bytes()==blob
    page.evaluate('window.downloadFallback=true')
    with page.expect_download() as d:page.locator('#rows tr').first.locator('button').click()
    assert Path(d.value.path()).read_bytes()==blob
    assert page.evaluate('signedCalls[0][1]')==60
    page.evaluate('window.downloadFallback=false')
    page.locator('#rows tr').nth(2).locator('button').click()
    page.wait_for_function("document.getElementById('notice').textContent.includes('SHA-256')")
    page.set_viewport_size({'width':375,'height':812})
    assert page.locator('#rows tr').first.locator('button').bounding_box()['height']>=44
    assert page.locator('#rf').evaluate('(el)=>el.scrollWidth <= el.clientWidth+2')
    page.evaluate('window.metaError=true')
    page.locator('#refresh').click();page.wait_for_function("document.getElementById('metadataNotice').textContent.includes('temporariamente')")
    assert 'CLIENTE FICTÍCIO' not in page.locator('#rows').inner_text()
    assert page.locator('#rows tr').count()==3
    browser.close()
    print('RF5 interface: 12 verificações aprovadas (pesquisa, estados, download, fallback, hash, celular e falha de metadados).')
