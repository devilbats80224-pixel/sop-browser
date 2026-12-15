"""SOP browser, bound to localhost. No upload API."""
import argparse, json, mimetypes, re, webbrowser
from threading import Timer
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer
from urllib.parse import urlsplit
from zipfile import BadZipFile
from xml.etree.ElementTree import ParseError

from catalog import Catalog
from office import preview

PUBLIC=Path(__file__).resolve().parent/"web"

class Handler(BaseHTTPRequestHandler):
    server_version="SOP-Browser"
    def send(self, data, kind, status=200):
        if isinstance(data,str): data=data.encode()
        self.send_response(status); self.headers_common(kind, len(data)); self.end_headers()
        if self.command!="HEAD": self.wfile.write(data)

    def headers_common(self, kind, size):
        self.send_header("Content-Type",kind)
        self.send_header("Content-Length",str(size))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("X-Frame-Options","SAMEORIGIN")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self' blob:; img-src 'self' data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'")

    def json(self,obj,status=200):
        self.send(json.dumps(obj,ensure_ascii=False),"application/json; charset=utf-8",status)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        host=self.headers.get("Host","")
        port=self.server.server_port
        if host not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
            self.json({"error":"僅允許本機存取"},403); return
        route=urlsplit(self.path).path
        files={"/":"index.html","/style.css":"style.css","/app.js":"app.js","/local-reader.js":"local-reader.js"}
        if route in files:
            path=PUBLIC/files[route]
            self.send(path.read_bytes(),(mimetypes.guess_type(path)[0] or "text/plain")+"; charset=utf-8"); return
        if route=="/api/library":
            docs=self.server.catalog.scan()
            self.json({"documents":[d.public() for d in docs.values()],"duplicates":self.server.catalog.duplicates,"folders":self.server.catalog.folders});return
        match=re.fullmatch(r"/api/(preview|pdf)/([a-z]{3,4}-[a-f0-9]{64})",route)
        if match:
            mode,key=match.groups(); entry=self.server.catalog.get(key)
            if not entry: self.json({"error":"找不到該文件，可能已刪除或移到資料夾外"},404);return
            try:
                if mode=="pdf" and entry.path.suffix.lower()==".pdf": self.pdf(entry);return
                if mode=="preview" and entry.path.suffix.lower() in {".docx",".pptx",".xlsx"}:
                    self.json(preview(entry.path));return
            except (ValueError, OSError, BadZipFile, KeyError, ParseError, RuntimeError):
                self.json({"error":"無法預覽：檔案不完整、已加密或超出支援範圍"},422);return
        self.json({"error":"找不到可預覽文件"},404)

    def pdf(self, entry):
        with entry.path.open("rb") as fh:
            if fh.read(5)!=b"%PDF-": self.json({"error":"不是有效的 PDF"},422);return
            total=entry.size; low=0; high=total-1; status=200
            if span:=self.headers.get("Range"):
                m=re.fullmatch(r"bytes=(\d*)-(\d*)",span)
                if not m or not any(m.groups()):
                    self.send_response(416); self.send_header("Content-Range",f"bytes */{total}"); self.end_headers();return
                a,b=m.groups(); low=int(a) if a else max(0,total-int(b))
                high=min(int(b),high) if a and b else high
                if low>high:
                    self.send_response(416); self.send_header("Content-Range",f"bytes */{total}"); self.end_headers();return
                status=206
            size=high-low+1; self.send_response(status)
            self.headers_common("application/pdf",size)
            self.send_header("Content-Disposition","inline")
            self.send_header("Accept-Ranges","bytes")
            if status==206: self.send_header("Content-Range",f"bytes {low}-{high}/{total}")
            self.end_headers()
            if self.command=="HEAD": return
            fh.seek(low)
            while size and (data:=fh.read(min(size,262144))):
                try: self.wfile.write(data)
                except (BrokenPipeError, ConnectionResetError): break
                size-=len(data)

class LoopbackHTTPServer(ThreadingHTTPServer):
    def server_bind(self):
        # HTTPServer's default calls socket.getfqdn even for a numeric IPv4
        # loopback. Startup must not depend on the host resolver.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address


def make_server(root,meta=None,port=8765):
    server=LoopbackHTTPServer(("127.0.0.1",port), Handler)
    server.catalog=Catalog(root,meta)
    return server

def main():
    p=argparse.ArgumentParser(description="唯讀本機 SOP 檔案庫")
    p.add_argument("--library",type=Path,default=Path("sop-library"));p.add_argument("--meta",type=Path,default=Path("local-corpus.json"));p.add_argument("--port",type=int,default=8765)
    p.add_argument("--open",action="store_true",help="用預設瀏覽器開啟")
    args=p.parse_args()
    with make_server(args.library,args.meta,args.port) as server:
        url=f"http://127.0.0.1:{server.server_port}"
        print(f"SOP 檔案庫：{url}",flush=True)
        if args.open: Timer(.3,webbrowser.open,args=(url,)).start()
        try: server.serve_forever()
        except KeyboardInterrupt: pass

if __name__=="__main__": main()
