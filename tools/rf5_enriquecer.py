"""Enriquecimento independente RF5. Não acessa o DNA nem altera o robô."""
import argparse
import datetime as dt
import getpass
import hashlib
import io
import json
import re
import subprocess
import tempfile
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
import fitz
from openpyxl import load_workbook

URL = 'https://ijcqgitluzefphomkkmo.supabase.co'
ADMIN = 'crm@credvix.com'
BUCKET = 'rf-documentos'
PAT = re.compile(r'^rf_([a-f0-9]{20})_([0-9]{6,7})_([0-9]{3})_(\d{4}-\d{2}-\d{2})_([an])_([a-f0-9]{64})\.zip$')
MAX_ZIP = 25 * 1024 * 1024
MAX_EXPANDED = 64 * 1024 * 1024

def digits(s): return re.sub(r'\D', '', s)
def norm(s):
    return ' '.join(''.join(x for x in unicodedata.normalize('NFKD',s) if not unicodedata.combining(x)).upper().split())
def cpf_valid(c):
    return bool(re.fullmatch(r'\d{11}',c) and len(set(c))>1 and all(sum(int(c[j])*(n+1-j) for j in range(n))*10%11%10==int(c[n]) for n in (9,10)))
def digest(b): return hashlib.sha256(b).hexdigest()
def batch_hash(v): return digest(json.dumps(v).encode())[:20]

def read_sheet(path):
    wb=load_workbook(path, read_only=True, data_only=True)
    try:
        s=wb['Export'];s.reset_dimensions();rows=iter(s.values);h=next(rows,())
        if len(h)<4 or h[0]!='nu_matricula' or h[1]!='co_adesao' or not str(h[3]).startswith('Data da promessa'): raise ValueError('cabecalho')
        queue=[]
        for i,r in enumerate(rows,2):
            if not any(x is not None for x in r) or (str(r[0]).startswith('Filtros aplicados:') and not any(r[1:])):continue
            mat,ade,_,day=(r+(None,)*4)[:4]
            mat,ade=str(mat).strip(),str(ade).strip()
            if isinstance(day,str):day=dt.datetime.strptime(day.strip(),'%d/%m/%Y')
            if not re.fullmatch(r'\d{9,10}',mat) or not re.fullmatch(r'\d{1,15}',ade) or not isinstance(day,dt.date): raise ValueError('linha invalida')
            queue.append((i,(ade,day.strftime('%Y-%m-%d'),mat)))
        if not queue:raise ValueError('planilha vazia')
        batches={}
        # Same serialization as the unchanged robot. Exact queue hash, including start line.
        for start in range(len(queue)):
            for mode,part in [('total',queue[start:]),('10',queue[start:start+10])]:
                b=batch_hash([mode,part]);batches[b]=dict(part)
        for line,(ade,day,mat) in queue:
            batches[batch_hash(['individual',line,ade,day,mat])]={line:(ade,day,mat)}
        return batches
    finally:wb.close()

def match_sheet(name,batches):
    m=PAT.fullmatch(name)
    if not m:return None
    batch,line,suffix,day,_,sha=m.groups()
    ref=batches.get(batch,{}).get(int(line))
    if not ref or ref[0][-3:].zfill(3)!=suffix or ref[1]!=day:return None
    return ref

def pending(name,ref,state='pendente',reason='aguardando_conferencia'):
    return dict(objeto=name,ade=ref[0],nome=None,cpf=None,situacao=state,motivo=reason)

def pdf_identity(data):
    with fitz.open(stream=data,filetype='pdf') as doc:
        if doc.is_encrypted or len(doc)>20:raise ValueError('pdf')
        txt='\n'.join(page.get_text(sort=True) for page in doc)
    if 'TERMO DE OP' not in norm(txt) or 'BENEFICIO DO INSS' not in norm(txt):raise ValueError('tipo')
    # Only beneficiary section; proxy/witness CPF is deliberately excluded.
    section=re.split(r'ALTERA[CÇ][AÃ]O DO DOMIC',txt,flags=re.I)[0]
    name=re.search(r'Nome do Benefici[aá]rio\s*:\s*([^\r\n]+)',section,re.I)
    cpf=re.search(r'\bCPF\s*:\s*(\d{3}[. ]?\d{3}[. ]?\d{3}[- ]?\d{2})\b',section,re.I)
    benefit=re.search(r'N[uú]mero do Benef[ií]cio\s*:\s*([0-9. -]+)',section,re.I)
    if not all([name,cpf,benefit]):raise ValueError('identidade pdf')
    n=' '.join(name.group(1).split());c=digits(cpf.group(1));b=digits(benefit.group(1))
    if len(n.split())<2 or not all(ch.isalpha() or ch in " '-’." for ch in n) or not cpf_valid(c) or len(b) not in (9,10):raise ValueError('campos')
    dates=set(re.findall(r'\bData\s*:\s*(\d{2}/\d{2}/\d{4})\b',txt,re.I))
    return n,c,b,dates

BASE = Path(__file__).resolve().parent
MODEL_DIR = BASE / 'tessdata'
MODEL_HASH = '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'
MODEL_URL = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata'

class OCRUnavailable(Exception):
    """Falha do ambiente. Nunca deve marcar documentos como inconclusivos."""

def ensure_model(folder):
    path = folder / 'eng.traineddata'
    try:
        if path.is_file() and path.stat().st_size == 4113088 and digest(path.read_bytes()) == MODEL_HASH:
            return
        print('Preparando o arquivo de idioma do OCR. Nenhum documento será enviado.')
        with urllib.request.urlopen(MODEL_URL, timeout=60) as response:
            data = response.read(4113089)
        if digest(data) != MODEL_HASH:
            raise OCRUnavailable('Arquivo de idioma inválido. Extraia novamente o pacote RF5.1.')
        folder.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            part = Path(tmp) / 'eng.traineddata'
            part.write_bytes(data)
            part.replace(path)
    except OSError as exc:
        raise OCRUnavailable('Arquivo de idioma indisponível. Extraia o ZIP completo em uma pasta gravável ou confira o acesso ao GitHub.') from exc

def read_image(png, ocr):
    if not png.startswith(b'\x89PNG\r\n\x1a\n') or len(png)<24 or png[12:16]!=b'IHDR':
        raise ValueError('png')
    width=int.from_bytes(png[16:20],'big')
    height=int.from_bytes(png[20:24],'big')
    if not (0 < width <= 8192 and 0 < height <= 8192 and width*height <= 12000000):
        raise ValueError('resolução')
    if ocr:
        # Compatibility with the original optional --ocr executable.
        try:
            run=subprocess.run([ocr,'stdin','stdout','--psm','6'],input=png,capture_output=True,check=True,timeout=40)
            return run.stdout.decode('utf-8','replace')
        except (OSError,subprocess.SubprocessError) as exc:
            raise OCRUnavailable('O mecanismo externo falhou. Reinicie sem o parâmetro --ocr.') from exc
    pix=fitz.Pixmap(png)
    if pix.alpha:
        pix=fitz.Pixmap(pix,0)
    if pix.n != 3:
        pix=fitz.Pixmap(fitz.csRGB,pix)
    if width*height <= 3000000:
        pix=fitz.Pixmap(pix,width*2,height*2)
        pix.set_dpi(192,192)
    try:
        # Explicit model path keeps the OCR independent of PATH and TESSDATA_PREFIX.
        directory='tessdata' if Path.cwd().resolve()==BASE else MODEL_DIR.as_posix()
        pdf=pix.pdfocr_tobytes(language='eng',tessdata=directory)
    except Exception as exc:
        raise OCRUnavailable('Falha do OCR integrado. Confirme que a pasta tessdata foi extraída junto com o iniciador.') from exc
    with fitz.open(stream=pdf,filetype='pdf') as doc:
        return doc[0].get_text(sort=True)

def preflight(ocr=None):
    if not ocr:
        ensure_model(MODEL_DIR)
    with fitz.open() as doc:
        page=doc.new_page(width=600,height=140)
        page.insert_text((28,82),'TESTE LOCAL 4826',fontsize=32)
        png=page.get_pixmap(dpi=144).tobytes('png')
    if '4826' not in read_image(png,ocr):
        raise OCRUnavailable('O teste de leitura falhou. Nenhum documento foi processado.')
    print('OCR local aprovado.' if ocr else 'OCR integrado aprovado.',flush=True)

def ocr_identity(png,ocr):
    text=read_image(png,ocr)
    # A result row must contain both CPF and benefit, not a login or an input label.
    entries=set()
    for line in text.splitlines():
        m=re.match(r'^\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .\-’\']{3,})\s+(\d{3}[., ]\d{3}[., ]\d{3}[- ]\d{2}|\d{11})\s+(\d{9,10})\b',line)
        if m:
            n,c,b=m.groups();c=digits(c)
            if cpf_valid(c):entries.add((norm(n),c,b.zfill(10)))
    if len(entries)!=1:raise ValueError('ocr ambigua')
    return entries.pop()

def validate_zip(name,blob,ref,ocr=None):
    result=pending(name,ref,'revisao','documento_inconclusivo')
    m=PAT.fullmatch(name)
    if not m or not 0<len(blob)<=MAX_ZIP or digest(blob)!=m.group(6):
        result['motivo']='integridade_falhou';return result
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            infos=z.infolist(); names=[x.filename for x in infos]
            terms=[n for n in names if re.fullmatch(r'termo_\d{3,}\.pdf',n)]
            allowed={'situacao.png','avisos_ade.txt',*terms}
            if len(names)!=len(set(names)) or set(names)-allowed or 'situacao.png' not in names or not terms or len(terms)>20 or sum(x.file_size for x in infos)>MAX_EXPANDED or z.testzip() is not None:raise ValueError('zip')
            ocr_name,ocr_cpf,ocr_ben=ocr_identity(z.read('situacao.png'),ocr)
            expected=dt.date.fromisoformat(ref[1]).strftime('%d/%m/%Y')
            ids=[pdf_identity(z.read(n)) for n in terms]
        for n,c,b,dates in ids:
            if norm(n)!=ocr_name or c!=ocr_cpf or b.zfill(10)!=ocr_ben or b.zfill(10)!=ref[2].zfill(10) or expected not in dates:
                result['motivo']='identidade_divergente';return result
        return dict(objeto=name,ade=ref[0],nome=ids[0][0],cpf=ocr_cpf,situacao='validado',motivo='identidade_validada')
    except (ValueError,RuntimeError,zipfile.BadZipFile,OSError,subprocess.SubprocessError):
        return result

class API:
    def __init__(self,key):self.key=key;self.token=None;self.refresh=None;self.expiry=0
    def call(self,path,method='GET',body=None,raw=False,anonymous=False,prefer=None):
        if not anonymous and time.monotonic()>=self.expiry-60:self.renew()
        headers={'apikey':self.key,'Accept':'application/json'}
        if not anonymous:headers['Authorization']='Bearer '+self.token
        if body is not None:headers['Content-Type']='application/json'
        if prefer:headers['Prefer']=prefer
        req=urllib.request.Request(URL+path,data=None if body is None else json.dumps(body).encode(),headers=headers,method=method)
        try:
            with urllib.request.urlopen(req,timeout=90) as response:
                data=response.read(MAX_ZIP+1 if raw else 5*1024*1024)
                if raw:return data
                return json.loads(data) if data else None
        except urllib.error.HTTPError as e:raise RuntimeError('HTTP '+str(e.code)) from None
    def session(self,data):
        if not data.get('access_token') or not data.get('refresh_token'):raise RuntimeError('sessao')
        self.token=data['access_token'];self.refresh=data['refresh_token'];self.expiry=time.monotonic()+int(data.get('expires_in',3600))
    def login(self,pw):
        self.session(self.call('/auth/v1/token?grant_type=password','POST',{'email':ADMIN,'password':pw},anonymous=True))
        u=self.call('/auth/v1/user')
        if u.get('email','').lower()!=ADMIN:raise RuntimeError('conta')
        access=self.call('/rest/v1/rf_acessos?select=publicar')
        if len(access)!=1 or not access[0]['publicar']:raise RuntimeError('acesso')
    def renew(self):
        if not self.refresh:raise RuntimeError('sessao expirada')
        self.session(self.call('/auth/v1/token?grant_type=refresh_token','POST',{'refresh_token':self.refresh},anonymous=True))
    def list(self):
        offset=0
        while True:
            data=self.call('/storage/v1/object/list/'+BUCKET,'POST',dict(prefix='',limit=100,offset=offset,sortBy=dict(column='name',order='asc')))
            for x in data:
                if PAT.fullmatch(x['name']):yield x['name']
            if len(data)<100:break
            offset+=100
    def states(self):
        result={};offset=0
        while True:
            rows=self.call('/rest/v1/rf_metadados?select=objeto,situacao&order=objeto&limit=200&offset='+str(offset))
            result.update({x['objeto']:x['situacao'] for x in rows})
            if len(rows)<200:return result
            offset+=200
    def save(self,row):
        m=PAT.fullmatch(row['objeto'])
        ref=dict(lote=m.group(1),linha=int(m.group(2)),ade=row['ade'],data_promessa=m.group(4))
        self.call('/rest/v1/rf_linhas_referencia?on_conflict=lote,linha','POST',ref,prefer='resolution=ignore-duplicates,return=minimal')
        row={**row,'atualizado_em':dt.datetime.now(dt.timezone.utc).isoformat()}
        self.call('/rest/v1/rf_metadados?on_conflict=objeto','POST',row,prefer='resolution=merge-duplicates,return=minimal')
    def download(self,name):
        return self.call('/storage/v1/object/authenticated/'+BUCKET+'/'+urllib.parse.quote(name,safe=''),raw=True)

def cycle(api,batches,ocr,retry):
    states=api.states();counts={'validado':0,'revisao':0,'sem_lote':0,'existente':0,'erro':0}
    for name in api.list():
        ref=match_sheet(name,batches)
        if ref is None:counts['sem_lote']+=1;continue
        if states.get(name)=='validado' or states.get(name)=='revisao' and not retry:counts['existente']+=1;continue
        try:
            row=validate_zip(name,api.download(name),ref,ocr);api.save(row);counts[row['situacao']]+=1
        except (RuntimeError,OSError):counts['erro']+=1
        n=counts['validado']+counts['revisao']+counts['erro']
        if n==1 or n%10==0:print(f"Conferidos nesta rodada: {n} | Validados: {counts['validado']} | Revisão: {counts['revisao']} | Erros: {counts['erro']}",flush=True)
    print('RF5 | '+' | '.join(f'{k}={v}' for k,v in counts.items()),flush=True)

def main():
    config=BASE/'js/config.js'
    if not config.exists():config=BASE.parent/'js/config.js'
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('planilha',type=Path,nargs='*')
    ap.add_argument('--config',type=Path,default=config)
    ap.add_argument('--ocr',help='Executável de OCR opcional. Por padrão usa o leitor integrado.')
    ap.add_argument('--testar-ocr',action='store_true')
    ap.add_argument('--assistido',action='store_true')
    ap.add_argument('--loop',action='store_true')
    ap.add_argument('--retry-review',action='store_true')
    args=ap.parse_args()
    preflight(args.ocr)
    if args.testar_ocr:return
    if args.assistido and not args.planilha:
        while True:
            path=input('Arraste a planilha original (.xlsx) para esta janela e pressione Enter (vazio cancela): ').strip().strip('"')
            if not path:return
            sheet=Path(path)
            if sheet.is_file() and sheet.suffix.lower()=='.xlsx':
                args.planilha=[sheet]
                break
            print('Selecione um arquivo .xlsx existente.')
    if not args.planilha:ap.error('Informe a planilha original.')
    if not args.config.is_file():raise SystemExit('Configuração ausente. Extraia o pacote completo, incluindo a pasta js.')
    conf=args.config.read_text(encoding='utf-8')
    key=re.search(r'supabaseKey\s*:\s*["\']([^"\']+)["\']',conf).group(1)
    if not key.startswith(('eyJ','sb_publishable_')):raise SystemExit('Chave pública inválida.')
    if key.startswith('eyJ'):
        import base64
        part=key.split('.')[1];claims=json.loads(base64.urlsafe_b64decode(part+'='*(-len(part)%4)))
        if claims.get('role')!='anon':raise SystemExit('Somente chave pública anon.')
    batches={}
    try:
        for sheet in args.planilha:batches.update(read_sheet(sheet))
    except (OSError,ValueError,KeyError,zipfile.BadZipFile):
        raise SystemExit('Planilha inválida ou inacessível. Confira a aba Export e as colunas A, B e D.') from None
    print('Planilha lida. Use a senha da conta administrativa do site. A digitação ficará oculta.')
    api=API(key)
    pw=getpass.getpass('Senha de '+ADMIN+' (não será salva): ')
    try:api.login(pw)
    except (RuntimeError,OSError) as e:
        reason=str(e) if re.fullmatch(r'HTTP \d{3}',str(e)) else 'verifique a conexão e a permissão da conta'
        raise SystemExit('Não foi possível entrar no site. '+reason+'.') from None
    finally:del pw
    print('Acesso confirmado. Conferindo arquivos. Para encerrar, use Ctrl+C.',flush=True)
    while True:
        cycle(api,batches,args.ocr,args.retry_review)
        if not args.loop:break
        print('Próxima verificação em 60 segundos.',flush=True)
        time.sleep(60)

if __name__=='__main__':
    try:main()
    except KeyboardInterrupt:print('RF5 encerrado. Robô não afetado.')
    except OCRUnavailable as exc:raise SystemExit('RF5 interrompido. '+str(exc)) from None
    except (OSError,RuntimeError,ValueError,AttributeError,EOFError):raise SystemExit('RF5 interrompido. Verifique a configuração, a sessão e a conexão.') from None
