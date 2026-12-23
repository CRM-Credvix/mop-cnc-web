"""Synthetic source and immutable archive checks."""
import hashlib
import io
import tempfile
from datetime import datetime
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import patch, Mock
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
    def test_broken_engine_keeps_pending(self):
        api=Mock()
        api.states.return_value={}
        api.list.return_value=[self.name]
        api.download.return_value=self.blob
        with patch.object(rf,'ocr_identity',side_effect=rf.OCRUnavailable('engine')):
            with self.assertRaises(rf.OCRUnavailable):
                rf.cycle(api,{self.batch:{2:self.ref}},None,False)
        api.save.assert_not_called()

    def test_model_hash(self):
        from contextlib import closing
        with tempfile.TemporaryDirectory() as folder:
            with patch.object(rf.urllib.request,'urlopen',return_value=closing(io.BytesIO(b'bad'))):
                with self.assertRaises(rf.OCRUnavailable):rf.ensure_model(Path(folder))
                self.assertFalse((Path(folder)/'eng.traineddata').exists())

    def test_engine_selftest_is_local(self):
        with patch.object(rf,'ensure_model'),patch.object(rf,'read_image',return_value='TESTE LOCAL 4826'),patch.object(rf,'API') as api,patch.object(rf,'read_sheet') as sheet,patch('sys.argv',['rf5','--testar-ocr']):
            rf.main()
            api.assert_not_called()
            sheet.assert_not_called()

    def test_no_external_binary(self):
        with patch.object(rf,'ensure_model'),patch.object(rf,'read_image',return_value=''),patch.object(rf,'API') as api,patch('sys.argv',['rf5','--assistido']):
            with self.assertRaises(rf.OCRUnavailable):rf.main()
            api.assert_not_called()

    def test_existing_entry_not_overwritten(self):
        api=Mock()
        api.states.return_value={self.name:'validado'}
        api.list.return_value=[self.name]
        rf.cycle(api,{self.batch:{2:self.ref}},None,True)
        api.download.assert_not_called()
        api.save.assert_not_called()

if __name__=='__main__':main()
