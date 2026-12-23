"""Synthetic source and immutable archive checks."""
import hashlib
import io
import tempfile
from datetime import datetime
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import patch
import zipfile
from openpyxl import Workbook
import rf5_enriquecer as rf

class WorkerTest(TestCase):
    def setUp(self):
        self.ref=('98765463','2026-11-24','1234567890')
        self.batch=rf.batch_hash(['total',[(2,self.ref)]])
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,'w') as z:
            z.writestr('situacao.png',b'not real png')
            z.writestr('termo_001.pdf',b'not real pdf')
        self.blob=stream.getvalue()
        self.name=f'rf_{self.batch}_000002_463_2026-11-24_n_{rf.digest(self.blob)}.zip'
    def test_workbook(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'test.xlsx'
            wb=Workbook();s=wb.active;s.title='Export'
            s.append(['nu_matricula','co_adesao','unused','Data da promessa (vale para a reconquista)'])
            s.append([self.ref[2],self.ref[0],None,datetime(2026,11,24)])
            wb.save(p)
            b=rf.read_sheet(p)
            self.assertEqual(rf.match_sheet(self.name,b),self.ref)
            for name in [self.name.replace(self.batch,'a'*20),self.name.replace('_463_','_999_'),self.name.replace('_000002_','_000003_'),self.name.replace('2026-11-24','2026-11-25')]:
                self.assertIsNone(rf.match_sheet(name,b))
    def test_hash_mismatch(self):
        r=rf.validate_zip(self.name,self.blob+b'X',self.ref)
        self.assertEqual(r['motivo'],'integridade_falhou')
        self.assertIsNone(r['nome']);self.assertIsNone(r['cpf'])
    def test_cpf(self):
        self.assertTrue(rf.cpf_valid('12345678909'))
        for c in ('11111111111','12345678901','123',''):
            self.assertFalse(rf.cpf_valid(c))
    def test_validated_only_on_agreement(self):
        ocr=('CLIENTE FICTICIO','12345678909','1234567890')
        pdf=('Cliente Fictício','12345678909','1234567890',{'24/11/2026'})
        with patch.object(rf,'ocr_identity',return_value=ocr),patch.object(rf,'pdf_identity',return_value=pdf):
            row=rf.validate_zip(self.name,self.blob,self.ref)
            self.assertEqual(row['situacao'],'validado')
        for wrong in [('Outra Pessoa',*pdf[1:]),(pdf[0],'98765432100',*pdf[2:]),(*pdf[:2],'1234567891',pdf[3]),(*pdf[:3],{'25/11/2026'})]:
            with patch.object(rf,'ocr_identity',return_value=ocr),patch.object(rf,'pdf_identity',return_value=wrong):
                row=rf.validate_zip(self.name,self.blob,self.ref)
                self.assertEqual(row['situacao'],'revisao')
                self.assertIsNone(row['cpf']);self.assertIsNone(row['nome'])
    def test_pdf_and_png_bad(self):
        self.assertEqual(rf.validate_zip(self.name,self.blob,self.ref)['situacao'],'revisao')
if __name__=='__main__':main()
