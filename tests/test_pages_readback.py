from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import runpy
import json
from hashlib import sha256
import subprocess
import sys
from sop_test_scratch import TemporaryDirectory
from threading import Thread
import unittest

ROOT = Path(__file__).resolve().parents[1]
COMMIT = "a" * 40


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


class PagesReadback(unittest.TestCase):
    def test_current_app_and_historical_guide_are_independently_pinned(self):
        with TemporaryDirectory() as directory:
            root=Path(directory)/"package"
            build=runpy.run_path(str(ROOT/"scripts/build-pages.py"))["build"]
            verify=runpy.run_path(str(ROOT/"scripts/verify-pages.py"))["verify"]
            build(root,COMMIT)
            verify(root,COMMIT)
            for name in ("app.js","sop/images/01-select-mobile.png","sop/images/sop-real-path-entry-desktop.png","sop/images/sop-real-path-saved-desktop.png","sop/images/sop-real-path-reselected-desktop.png","sop/images/sop-real-search-desktop.png","sop/images/sop-real-search-mobile.png","sop/images/webkit-remember-name.png","sop/images/webkit-reselect-name.png"):
                path=root/name;old=path.read_bytes()
                manifest=root/"build.json";original=manifest.read_bytes()
                changed=old+b"x";path.write_bytes(changed)
                listing=json.loads(original);listing["sha256"][name]=sha256(changed).hexdigest()
                manifest.write_text(json.dumps(listing))
                with self.assertRaises(AssertionError):verify(root,COMMIT)
                path.write_bytes(old);manifest.write_bytes(original)

    def test_exact_artifact_and_missing_or_changed_worker(self):
        with TemporaryDirectory() as directory:
            published = Path(directory) / "published"
            expected = Path(directory) / "expected"
            build = runpy.run_path(str(ROOT / "scripts/build-pages.py"))["build"]
            build(expected, COMMIT)
            build(published, COMMIT)
            with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=published)) as http:
                worker = Thread(target=http.serve_forever, daemon=True)
                worker.start()
                try:
                    cmd = [sys.executable, str(ROOT / "scripts/readback-pages.py"), str(expected),
                           "--commit", COMMIT, "--base", f"http://127.0.0.1:{http.server_port}"]
                    def check():
                        return subprocess.run(cmd, capture_output=True, text=True, timeout=15)
                    ok = check()
                    self.assertEqual(ok.returncode, 0, ok.stderr)
                    icon=published/"icon-192.png";original_icon=icon.read_bytes()
                    icon.write_bytes(original_icon[:-1]+bytes([original_icon[-1]^1]))
                    self.assertNotEqual(check().returncode,0,"changed app icon must fail published readback")
                    icon.write_bytes(original_icon)
                    guide=published / "sop/images/01-select-mobile.png"
                    original=guide.read_bytes();guide.write_bytes(original[:-1]+bytes([original[-1]^1]))
                    self.assertNotEqual(check().returncode,0,"changed actual screenshot must fail published readback")
                    guide.write_bytes(original)
                    (published / "pdf.worker.min.mjs").unlink()
                    missing = check()
                    self.assertNotEqual(missing.returncode, 0)
                    self.assertIn("pdf.worker.min.mjs: expected HTTP 200; actual HTTP Error 404", missing.stderr)
                    (published / "pdf.worker.min.mjs").write_text("different")
                    changed = check()
                    self.assertNotEqual(changed.returncode, 0)
                    self.assertIn("pdf.worker.min.mjs: expected exact published bytes", changed.stderr)
                finally:
                    http.shutdown()
                    worker.join(timeout=3)
