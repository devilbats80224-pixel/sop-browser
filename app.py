"""SOP browser: loopback by default; opt-in authenticated private LAN TLS."""
import argparse, codecs, base64, hmac, ipaddress, json, mimetypes, re, ssl, stat, webbrowser
from threading import Timer
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer
from urllib.parse import urlsplit
from zipfile import BadZipFile
from xml.etree.ElementTree import ParseError

from catalog import TEXT_SUFFIXES, Catalog, ConfinedCatalog
from office import preview

PUBLIC=Path(__file__).resolve().parent/"web"
OFFICE_RUNTIME=set(json.loads((PUBLIC/"office-runtime/vendor-manifest.json").read_text())["files"])|{"office-runtime/engine.html","office-runtime/engine.mjs","office-runtime/engine.css","office-runtime/sw.js","office-runtime/book-reader.mjs","office-runtime/iwork-reader-worker.mjs","office-runtime/iwork-source.mjs","office-runtime/verified-iwork-source.mjs","office-runtime/logical-grid.mjs","office-runtime/vendor-manifest.json"}

DIGEST_RUNTIME=set(json.loads((PUBLIC/"local-digest-runtime/vendor-manifest.json").read_text())["files"])|set(json.loads((PUBLIC/"local-inflate-runtime/vendor-manifest.json").read_text())["files"])|{"local-zip.mjs","local-digest.mjs","local-digest-runtime/vendor-manifest.json","local-inflate-runtime/vendor-manifest.json"}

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
        if urlsplit(self.path).path.lstrip("/") in OFFICE_RUNTIME:
            self.send_header("Content-Security-Policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'sha256-IQhpXAFobTVkkzJPA0Kf96r+hUCNDv9mw116brClUmM='; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self' blob:; img-src data: blob:; font-src 'self' data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'")
        else: self.send_header("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'self' blob:; img-src 'self' data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'")

    def json(self,obj,status=200):
        self.send(json.dumps(obj,ensure_ascii=False),"application/json; charset=utf-8",status)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        port=self.server.server_port
        hosts=self.headers.get_all("Host", [])
        lan=getattr(self.server,"lan_name",None)
        allowed={f"{lan}:{port}"} if lan else {f"127.0.0.1:{port}",f"localhost:{port}"}
        if lan and port==443: allowed.add(lan)
        if len(hosts)!=1 or hosts[0].lower() not in allowed:
            self.json({"error":"不允許此主機位址"},403); return
        if lan:
            origin=self.headers.get("Origin")
            if (origin and origin!="https://"+hosts[0].lower()) or self.headers.get("Sec-Fetch-Site") in {"cross-site","same-site"}:
                self.json({"error":"不允許跨來源存取"},403); return
            auth=self.headers.get_all("Authorization", [])
            if len(auth)!=1 or not hmac.compare_digest(auth[0].encode("latin1"),self.server.credential):
                self.send_response(401)
                self.send_header("WWW-Authenticate",'Basic realm="Private SOP"')
                self.headers_common("text/plain; charset=utf-8",0)
                self.end_headers();return
        request=urlsplit(self.path)
        route=request.path
        files={"/":"index.html","/style.css":"style.css","/app.js":"app.js","/local-reader.js":"local-reader.js", **{"/"+n:n for n in ("mobile-pdf.mjs","local-pdf-range.mjs","pdf.min.mjs","pdf.worker.min.mjs","pdfjs-LICENSE.txt")}}
        if route.lstrip("/") in OFFICE_RUNTIME|DIGEST_RUNTIME: files[route]=route.lstrip("/")
        if route in files:
            path=PUBLIC/files[route]
            data=path.read_bytes()
            if lan and route=="/":
                data=data.replace(b'<html lang="zh-Hant-TW">', b'<html lang="zh-Hant-TW" data-private-lan="true">', 1)
            self.send(data,("text/javascript" if path.suffix in {".mjs",".js"} else "application/wasm" if path.suffix==".wasm" else mimetypes.guess_type(path)[0] or "text/plain")+"; charset=utf-8"); return
        if route=="/api/library":
            try: docs=self.server.catalog.scan()
            except OSError:
                self.json({"error":"指定的文件庫目前無法讀取"},503);return
            self.json({"documents":[d.public() for d in docs.values()],"duplicates":self.server.catalog.duplicates,"folders":self.server.catalog.folders});return
        match=re.fullmatch(r"/api/(preview|pdf)/([a-z]{2,4}-[a-f0-9]{64})",route)
        if match:
            mode,key=match.groups()
            try: entry=self.server.catalog.get(key)
            except OSError:
                self.json({"error":"指定的文件庫目前無法讀取"},503);return
            if not entry: self.json({"error":"找不到該文件，可能已刪除或移到資料夾外"},404);return
            if entry.preview != "ready":
                self.json({"error":"此檔案不提供網頁預覽"},422);return
            try:
                if mode=="pdf" and entry.path.suffix.lower()==".pdf": self.pdf(entry);return
                if mode=="preview" and entry.path.suffix.lower() in TEXT_SUFFIXES:
                    unsafe = re.compile(r"[\x00-\x08\x0b\x0e-\x1f\x7f]")
                    unsafe_bytes = re.compile(br"[\x00-\x08\x0b\x0e-\x1f\x7f]")
                    with self.server.catalog.open_file(entry.path,entry.stat) as stream:
                        prefix=stream.read(3)
                        utf16=prefix.startswith((b"\xff\xfe",b"\xfe\xff"))
                        bom=prefix.startswith(b"\xef\xbb\xbf")
                        def decode(encoding, inspect_raw=False):
                            stream.seek(0)
                            decoder=codecs.getincrementaldecoder(encoding)(errors="strict")
                            parts=[];invalid=False;controls=False;raw_controls=False
                            while chunk:=stream.read(1024*1024):
                                if inspect_raw and not raw_controls:
                                    raw_controls=bool(unsafe_bytes.search(chunk))
                                if invalid: continue
                                try:
                                    part=decoder.decode(chunk,final=False)
                                except UnicodeError:
                                    invalid=True;parts.clear();continue
                                controls=controls or bool(unsafe.search(part))
                                parts.append(part)
                            if not invalid:
                                try:
                                    part=decoder.decode(b"",final=True)
                                    controls=controls or bool(unsafe.search(part));parts.append(part)
                                except UnicodeError:
                                    invalid=True;parts.clear()
                            return ("".join(parts) if not invalid else "",invalid,controls,raw_controls)
                        value,invalid,controls,raw_controls=decode("utf-16" if utf16 else "utf-8-sig",not utf16 and not bom)
                        if invalid:
                            can_retry=not utf16 and not bom and not raw_controls
                            if request.query!="encoding=big5" or not can_retry:
                                self.json({"error":"無法讀取純文字；請使用 UTF-8 或含 BOM 的 UTF-16。","big5":can_retry},422);return
                            value,invalid,controls,_=decode("cp950")
                            if invalid or controls:
                                self.json({"error":"Big5／CP950 無法解碼這份文件。"},422);return
                            self.json({"text":value,"encoding":"big5"});return
                    if controls:
                        self.json({"error":"無法讀取純文字；文件含有不支援的控制字元。"},422);return
                    self.json({"text":value});return
                if mode=="preview" and entry.path.suffix.lower() in {".docx",".pptx",".xlsx"}:
                    with self.server.catalog.open_file(entry.path,entry.stat) as stream:
                        self.json(preview(stream,entry.path.suffix.lower()));return
            except (ValueError, OSError, BadZipFile, KeyError, ParseError, RuntimeError):
                self.json({"error":"無法預覽：檔案不完整、已加密或超出支援範圍"},422);return
        self.json({"error":"找不到可預覽文件"},404)

    def pdf(self, entry):
        with self.server.catalog.open_file(entry.path,entry.stat) as fh:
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


class PrivateLanServer(LoopbackHTTPServer):
    def finish_request(self, request, client_address):
        # TLS handshakes run in a request thread, with an I/O timeout.
        request.settimeout(10)
        try:
            with self.tls.wrap_socket(request, server_side=True) as secure:
                super().finish_request(secure, client_address)
        except (OSError, ssl.SSLError):
            return

    def server_close(self):
        super().server_close()
        if hasattr(self,"catalog"): self.catalog.close()


def make_server(root,meta=None,port=8765,*,lan_host=None,lan_name=None,certificate=None,private_key=None,password_file=None,smb_mount_root=None):
    settings=(lan_host,lan_name,certificate,private_key,password_file)
    if all(x is None for x in settings) and smb_mount_root is None:
        server=LoopbackHTTPServer(("127.0.0.1",port),Handler)
        try:
            server.catalog=Catalog(root,meta)
            return server
        except Exception:
            server.server_close()
            raise
    if not all(settings) or meta is not None:
        raise ValueError("Private LAN requires bind/name/TLS/password and one explicit library (no metadata import)")
    addr=ipaddress.IPv4Address(lan_host)
    # RFC1918 allows only deliberately addressed private IPv4; loopback also
    # permitted for local acceptance. Never listen on wildcard or public IPs.
    allowed=any(addr in ipaddress.IPv4Network(n) for n in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16","127.0.0.0/8"))
    name=lan_name.lower()
    if not allowed or not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?",name):
        raise ValueError("Use an explicit private IPv4 and valid TLS hostname")
    pw=Path(password_file)
    if pw.is_symlink() or not pw.is_file() or stat.S_IMODE(pw.stat().st_mode)&0o077:
        raise ValueError("Password file must be a real, owner-readable-only file (chmod 600)")
    with pw.open("rb") as f: password=f.read(1025).rstrip(b"\r\n")
    if not re.fullmatch(rb"[!-~]{24,128}",password):
        raise ValueError("Private LAN password must be 24–128 printable ASCII characters without spaces")
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(certificate,private_key)
    catalog=ConfinedCatalog(root,smb_mount_root=smb_mount_root)
    try:
        server=PrivateLanServer((lan_host,port),Handler)
    except BaseException:
        catalog.close();raise
    server.catalog=catalog
    server.credential=b"Basic "+base64.b64encode(b"sop:"+password)
    server.lan_name=name
    server.tls=ctx
    return server


def main():
    p=argparse.ArgumentParser(description="唯讀本機 SOP 檔案庫")
    p.add_argument("--library",type=Path);p.add_argument("--meta",type=Path);p.add_argument("--port",type=int,default=8765)
    p.add_argument("--open",action="store_true",help="用預設瀏覽器開啟")
    p.add_argument("--private-lan",action="store_true")
    p.add_argument("--bind");p.add_argument("--lan-name")
    p.add_argument("--certificate",type=Path);p.add_argument("--private-key",type=Path)
    p.add_argument("--password-file",type=Path)
    p.add_argument("--smb-mount-root",type=Path,help="require a live mounted share at this canonical absolute path")
    args=p.parse_args()
    settings=dict(lan_host=args.bind,lan_name=args.lan_name,certificate=args.certificate,
                  private_key=args.private_key,password_file=args.password_file)
    if args.private_lan and (not args.library or not all(settings.values()) or args.meta or args.open):
        p.error("Private LAN requires an explicit absolute --library, --bind, --lan-name, TLS files and password file; no --meta/--open")
    if not args.private_lan and (any(settings.values()) or args.smb_mount_root is not None):
        p.error("LAN flags require explicit --private-lan")
    with make_server(args.library or Path("sop-library"),
                     None if args.private_lan else args.meta or Path("local-corpus.json"),
                     args.port,smb_mount_root=args.smb_mount_root,**settings) as server:
        url=(f"https://{args.lan_name}:{server.server_port}" if args.private_lan else
             f"http://127.0.0.1:{server.server_port}")
        print(f"SOP 檔案庫：{url}",flush=True)
        if args.open: Timer(.3,webbrowser.open,args=(url,)).start()
        try: server.serve_forever()
        except KeyboardInterrupt: pass

if __name__=="__main__": main()
