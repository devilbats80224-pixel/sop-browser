from sop_test_scratch import TemporaryDirectory
import base64, http.client, os, ssl, subprocess, tempfile, threading, unittest
from pathlib import Path
from contextlib import closing
from unittest.mock import patch
from catalog import ConfinedCatalog
from app import make_server
from make_demo import pdf, docx, pptx, xlsx

class LanTests(unittest.TestCase):
    def test_https_auth_read_only_and_confinement(self):
        with TemporaryDirectory() as tmp:
            base=Path(tmp).resolve()
            root=base/'documents'
            docs=root/'Vendor'/'Model'/'Chamber'
            docs.mkdir(parents=True)
            for writer in (pdf, docx, pptx, xlsx): writer(docs/("demo-sop."+writer.__name__))
            outside=base/'unshared.pdf'; outside.write_bytes(b'%PDF-1.4 outside marker')
            (docs/'linked.pdf').symlink_to(outside)
            os.link(outside,docs/'hardlink.pdf')
            (docs/'outside-directory').symlink_to(base,target_is_directory=True)
            password='fixture-secret-not-production-1234'
            pw=base/'secret'; pw.write_text(password+'\n'); pw.chmod(0o600)
            cert=base/'cert.pem'; key=base/'key.pem'
            subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(key),'-out',str(cert),'-days','1','-subj','/CN=127.0.0.1'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            auth='Basic '+base64.b64encode(('sop:'+password).encode()).decode()
            with make_server(root,None,0,lan_host='127.0.0.1',lan_name='127.0.0.1',certificate=cert,private_key=key,password_file=pw) as server:
                t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
                def get(path,headers=None,method='GET'):
                    with closing(http.client.HTTPSConnection('127.0.0.1',server.server_port,context=ssl._create_unverified_context())) as c:
                        c.request(method,path,headers=headers or {})
                        r=c.getresponse();return r.status,dict(r.getheaders()),r.read()
                try:
                    for path in ['/','/api/library','/api/pdf/pdf-'+'a'*64,'/app.js']:
                        status, headers, body=get(path)
                        self.assertEqual(status,401,path);self.assertIn('WWW-Authenticate',headers)
                        self.assertNotIn(b'Vendor',body)
                    creds={'Authorization':auth}
                    self.assertEqual(get('/api/library',{'Authorization':'Basic bad'})[0],401)
                    self.assertEqual(get('/',{**creds,'Host':'wrong.example'})[0],403)
                    self.assertEqual(get('/api/library',{**creds,'Sec-Fetch-Site':'cross-site'})[0],403)
                    self.assertEqual(get('/',creds)[0],200)
                    status, h, body=get('/api/library',creds)
                    self.assertEqual(status,200);self.assertEqual(h['Cache-Control'],'no-store')
                    import json
                    js=json.loads(body)
                    self.assertIn('Vendor/Model/Chamber',js['folders'])
                    self.assertNotIn(b'outside-directory',body)
                    self.assertNotIn(b'hardlink.pdf',body)
                    entries={e['kind']:e['id'] for e in js['documents']}
                    self.assertEqual(set(entries),{'pdf','docx','pptx','xlsx'})
                    for kind, part in [('docx','blocks'),('pptx','slides'),('xlsx','sheets')]:
                        res=get('/api/preview/'+entries[kind],creds)
                        self.assertEqual(res[0],200,kind);self.assertIn(part,json.loads(res[2]))
                    pdf_route='/api/pdf/'+entries['pdf']
                    self.assertEqual(get(pdf_route,{**creds,'Range':'bytes=0-4'})[2],b'%PDF-')
                    for path in ['/api/pdf/../../unshared.pdf','/api/pdf/%2e%2e%2funshared.pdf','/api/pdf/pdf-'+'a'*64]:
                        self.assertEqual(get(path,creds)[0],404)
                    self.assertNotIn(b'outside marker',body)
                    self.assertEqual(get('/api/library',creds,'POST')[0],501)
                    original=docs/'demo-sop.pdf'
                    original_entry=server.catalog.get(entries['pdf'])
                    original.unlink();original.symlink_to(outside)
                    with self.assertRaises(OSError):
                        server.catalog.open_file(original_entry.path,original_entry.stat)
                    self.assertEqual(get(pdf_route,creds)[0],404)
                    server.catalog.mount=root
                    server.catalog.mount_identity=server.catalog.identity
                    with patch('catalog.os.path.ismount',return_value=False):
                        self.assertEqual(get('/api/library',creds)[0],503)
                        self.assertEqual(get(pdf_route,creds)[0],503)
                finally:
                    server.shutdown();t.join()

    def test_lan_mode_refuses_partial_config_or_wildcard_bind(self):
        with TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                make_server(tmp,None,0,lan_host='127.0.0.1')
            with self.assertRaises(ValueError):
                make_server(tmp,None,0,lan_host='0.0.0.0',lan_name='sop.internal',certificate='cert',private_key='key',password_file='password')


    def test_explicit_smb_root_fails_closed_before_mount_and_after_mount_loss(self):
        with TemporaryDirectory() as tmp:
            p=Path(tmp).resolve()
            mount=p/'mount'
            docs=mount/'approved'
            docs.mkdir(parents=True)
            pdf(docs/'live.pdf')
            with self.assertRaisesRegex(ValueError,'mount'):
                ConfinedCatalog(docs,smb_mount_root=mount)
            with patch('catalog.os.path.ismount',return_value=True):
                cat=ConfinedCatalog(docs,smb_mount_root=mount)
            try:
                with patch('catalog.os.path.ismount',return_value=True):
                    self.assertEqual(len(cat.scan(force=True)),1)
                with patch('catalog.os.path.ismount',return_value=False):
                    with self.assertRaisesRegex(OSError,'mount'):
                        cat.scan()
                mount.rename(p/'old-mount')
                docs.mkdir(parents=True)
                pdf(docs/'unexpected-fallback.pdf')
                with patch('catalog.os.path.ismount',return_value=True):
                    with self.assertRaisesRegex(OSError,'mount'):
                        cat.scan()
            finally:
                cat.close()
