import http.client
import json
import os
from pathlib import Path
from sop_test_scratch import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from app import make_server
from make_demo import pdf, docx, pptx, xlsx

class StartupTests(unittest.TestCase):
    def test_numeric_loopback_does_not_resolve_dns(self):
        with TemporaryDirectory() as root, patch("socket.getfqdn", side_effect=AssertionError("Unexpected DNS lookup during numeric loopback startup")):
            with make_server(Path(root), port=0) as server:
                self.assertEqual(server.server_address[0], "127.0.0.1")
                self.assertGreater(server.server_port, 0)


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        parent=Path(self.temp.name)
        self.root=parent/"public"; folder=self.root/"設備商"/"機型 X"/"除氣腔室"
        folder.mkdir(parents=True)
        self.paths={}
        for fn in [pdf,docx,pptx,xlsx]:
            path=folder/("功能測試."+fn.__name__); fn(path); self.paths[fn.__name__]=path
        self.server=make_server(self.root,port=0); self.server.catalog.interval=0
        self.thread=Thread(target=self.server.serve_forever,kwargs={"poll_interval":.04},daemon=True); self.thread.start()
        self.addCleanup(self.server.server_close); self.addCleanup(self.server.shutdown)
    def get(self,path,headers=None,method="GET"):
        conn=http.client.HTTPConnection("127.0.0.1",self.server.server_port,timeout=5)
        try:
            conn.request(method,path,headers=headers or {})
            r=conn.getresponse();return r.status,dict(r.getheaders()),r.read()
        finally:conn.close()
    def docs(self):
        status,_, b=self.get("/api/library")
        self.assertEqual(status,200)
        return {x["kind"]:x for x in json.loads(b)["documents"]}
    def test_complete_large_text_preview_uses_original_content(self):
        value="開始\n"+("晶圓\n"*310000)+"結尾 END"
        path=self.root/"large.txt"
        path.write_text(value,encoding="utf-8")
        self.assertGreater(path.stat().st_size,2*1024*1024)
        doc=self.docs()["txt"]
        self.assertEqual(doc["preview"],"ready")
        status,_,data=self.get("/api/preview/"+doc["id"])
        self.assertEqual(status,200)
        self.assertEqual(json.loads(data)["text"],value)

    def test_four_types_same_folders_autodiscovered(self):
        docs=self.docs()
        self.assertEqual(set(docs),{"pdf","docx","pptx","xlsx"})
        for r in docs.values():
            self.assertEqual((r["vendor"],r["model"],r["topic"]),("設備商","機型 X","除氣腔室"))
        for kind, needle in {"docx":"設備保養 SOP","pptx":"腔室保養","xlsx":"點檢表"}.items():
            status,_,data=self.get("/api/preview/"+docs[kind]["id"])
            self.assertEqual(status,200); self.assertIn(needle,data.decode())
        status,h,data=self.get("/api/pdf/"+docs["pdf"]["id"],{"Range":"bytes=0-4"})
        self.assertEqual((status,h["Content-Type"],data),(206,"application/pdf",b"%PDF-"))
        self.assertEqual(self.get("/api/pdf/"+docs["pdf"]["id"],{"Range":"bytes=9999999-"})[0],416)
    def test_move_preserves_link_and_revision_stays_separate(self):
        docs=self.docs(); key=docs["pdf"]["id"]; dest=self.root/"另一個分類"/"中文 空格.pdf"
        dest.parent.mkdir();self.paths["pdf"].rename(dest)
        current=self.docs()["pdf"]
        self.assertEqual(current["id"],key);self.assertTrue(current["path"].endswith("中文 空格.pdf"))
        self.assertEqual(self.get("/api/pdf/"+key)[0],200)
        copy=dest.with_name("同名其他版本.pdf");copy.write_bytes(dest.read_bytes()+b"\n% revision")
        self.assertEqual(len([x for x in self.server.catalog.scan().values() if x.path.suffix==".pdf"]),2)
        dest.unlink();self.assertEqual(self.get("/api/pdf/"+key)[0],404)
    def test_new_file_without_manual_registration_and_no_duplicates(self):
        docs=self.docs(); start=len(docs)
        new=self.root/"第二份.docx";new.write_bytes(self.paths["docx"].read_bytes()+b"new distinct bytes")
        self.assertEqual(len(self.server.catalog.scan()),start+1)
        (self.root/"複製同檔.docx").write_bytes(new.read_bytes())
        self.assertEqual(len(self.server.catalog.scan()),start+1)
    def test_index_returns_real_folder_paths_including_empty_folders(self):
        (self.root/"自訂分類"/"沒有檔案").mkdir(parents=True)
        result=json.loads(self.get("/api/library")[2])
        self.assertEqual(len(result["documents"]),4)
        self.assertIn("自訂分類/沒有檔案",result["folders"])
        self.assertIn("設備商/機型 X/除氣腔室",result["folders"])
    def test_untrusted_host_and_inactive_source(self):
        self.assertEqual(self.get("/api/library",{"Host":"attacker.example"})[0],403)
        (self.root/"embedded.html").write_text("<script>alert(1)</script>")
        self.assertNotIn("html",self.docs())
        self.assertEqual(self.get("/api/library",method="POST")[0],501)
    def test_outside_symlink_and_xml_entity_rejected(self):
        outside=self.root.parent/"outside";outside.mkdir();pdf(outside/"hidden.pdf")
        try: os.symlink(outside/"hidden.pdf",self.root/"symbolic.pdf")
        except (OSError, NotImplementedError): pass
        self.assertEqual(len(self.server.catalog.scan()),4)
        z=self.root/"evil.docx"
        with ZipFile(z,"w") as f: f.writestr("word/document.xml",b"<!DOCTYPE x [<!ENTITY t SYSTEM 'https://invalid.example/'>]><x>&t;</x>")
        key=next(k for k,e in self.server.catalog.scan().items() if e.path==z.resolve())
        self.assertEqual(self.get("/api/preview/"+key)[0],422)
