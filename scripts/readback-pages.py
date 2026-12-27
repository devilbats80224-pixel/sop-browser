"""Independently verify every published code asset against the attested artifact."""
import argparse
import json
from pathlib import Path
import runpy
import urllib.request

TemporaryDirectory = runpy.run_path(str(Path(__file__).resolve().parents[1] / "tests" / "sop_test_scratch.py"))["TemporaryDirectory"]
verify = runpy.run_path(str(Path(__file__).with_name("verify-pages.py")))["verify"]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError(f"Unexpected asset redirect: {code}")


def readback(expected, commit, base):
    verify(expected, commit)
    manifest = (expected / "build.json").read_bytes()
    assets = json.loads(manifest)["sha256"]
    opener = urllib.request.build_opener(NoRedirect, urllib.request.ProxyHandler({}))
    with TemporaryDirectory() as directory:
        target = Path(directory)
        for name in ["build.json", *sorted(assets)]:
            source = expected / name
            size = source.stat().st_size
            request = urllib.request.Request(f"{base.rstrip('/')}/{name}?v={commit}")
            try:
                with opener.open(request, timeout=8) as response:
                    actual = response.read(size + 1)
            except (OSError, ValueError) as error:
                raise ValueError(f"{name}: expected HTTP 200; actual {error}") from error
            if actual != source.read_bytes():
                raise ValueError(f"{name}: expected exact published bytes ({size}); actual differs ({len(actual)} bytes)")
            (target / name).parent.mkdir(parents=True,exist_ok=True)
            (target / name).write_bytes(actual)
        (target / ".nojekyll").touch()
        verify(target, commit)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expected", type=Path)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--base", required=True)
    args = parser.parse_args()
    readback(args.expected, args.commit, args.base)
