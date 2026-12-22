"""Allocate and verify macOS fixtures before any Python or child write."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory as _TemporaryDirectory


class _OwnedExternal:
    def __init__(self):
        helper = Path(__file__).with_name("test-scratch.mjs").as_uri()
        self.spec = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e",
             "const m=await import(process.argv[1]); const s=await m.makeScratch('sop-python-');"
             "console.log(JSON.stringify({path:s.path,...s.identity}))", helper],
            text=True,
        ))
        self.name = self.spec["path"]
        self.previous = {}
        self._check()

    def _check(self):
        p = Path(self.name)
        st = p.lstat()
        if (p.resolve() != p or not p.is_dir()
                or (st.st_dev, st.st_ino) != (self.spec["dev"], self.spec["ino"])
                or p.parent.stat().st_dev != st.st_dev):
            raise RuntimeError("SOP Python scratch changed; subtree not adopted or removed")
        return p

    def route(self):
        self._check()
        for key in ("TMPDIR", "TMP", "TEMP"):
            self.previous[key] = os.environ.get(key)
            os.environ[key] = self.name
        return self

    def __enter__(self):
        return self.name

    def __exit__(self, *exc):
        self.cleanup()

    def cleanup(self):
        if not self.previous:
            return
        for key, value in self.previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.previous.clear()
        shutil.rmtree(self._check())


def TemporaryDirectory():
    if sys.platform != "darwin" or (
        os.environ.get("GITHUB_ACTIONS") == "true"
        and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
    ):
        return _TemporaryDirectory()
    return _OwnedExternal().route()
