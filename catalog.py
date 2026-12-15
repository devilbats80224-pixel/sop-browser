"""Read-only, local content index; no network calls or imported file execution."""
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from threading import RLock
from urllib.parse import urlsplit
import json
import re
import time

SUPPORTED = {".pdf", ".docx", ".pptx", ".xlsx"}
MAX_BYTES = 128 * 1024 * 1024

@dataclass(frozen=True)
class Entry:
    key: str
    path: Path
    relative: str
    size: int
    mtime: int
    facets: tuple[str, ...]
    sources: tuple[str, ...]
    title: str

    def public(self):
        return dict(id=self.key, name=self.title or self.path.stem, filename=self.path.name,
                    path=self.relative, size=self.size, modified=self.mtime, kind=self.path.suffix[1:].lower(),
                    vendor=self.facets[0], model=self.facets[1], topic=self.facets[2], sources=self.sources)

def metadata(path):
    if not path or not path.is_file() or path.is_symlink():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    rows = data if isinstance(data, list) else data.get("documents", data.get("items", []))
    if not isinstance(rows, list):
        return {}
    result = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        key = row.get("sha256") or row.get("sha") or row.get("content_sha256")
        if not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{64}", key):
            continue
        links = row.get("sources") or row.get("urls") or row.get("source_urls") or row.get("source_url") or row.get("sourceUrl") or row.get("url") or []
        if isinstance(links, str): links = [links]
        safe = []
        if isinstance(links, list):
            for u in links:
                if isinstance(u, dict): u = u.get("url")
                if not isinstance(u, str): continue
                try:
                    p = urlsplit(u)
                    if p.scheme == "https" and p.hostname and not p.username and not p.password:
                        safe.append(u)
                except ValueError:
                    continue
        result[key] = (str(row.get("title") or row.get("display_title") or "")[:240], tuple(dict.fromkeys(safe)))
    return result

class Catalog:
    def __init__(self, root, meta=None, interval=2):
        self.root = Path(root).resolve(strict=True)
        if not self.root.is_dir():
            raise ValueError("Select a document directory")
        self.meta = meta
        self.interval = interval
        self.guard = RLock()
        self.seen = {}
        self.docs = {}
        self.folders = ()
        self.scanned = float("-inf")
        self.duplicates = 0

    def scan(self, force=False):
        with self.guard:
            if not force and time.monotonic() - self.scanned < self.interval:
                return self.docs
            try:
                annotations = metadata(self.meta)
            except (OSError, ValueError, AttributeError):
                annotations = {}
            current, docs = {}, {}
            folders = []
            duplicates = 0
            for path in sorted(self.root.rglob("*")):
                try:
                    relative = path.relative_to(self.root)
                    if (any(s.startswith((".", "~$")) for s in relative.parts)
                            or relative.parts[0] in {"__MACOSX", "node_modules"}):
                        continue
                    if path.is_symlink() or path.resolve(strict=True) != path:
                        continue
                    if path.is_dir():
                        folders.append(relative.as_posix())
                        continue
                    if not path.is_file() or path.suffix.lower() not in SUPPORTED:
                        continue
                    st = path.stat()
                    if not 0 < st.st_size <= MAX_BYTES:
                        continue
                    stamp = (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
                    key = self.seen.get(stamp)
                    if not key:
                        with path.open("rb") as fh:
                            h = sha256()
                            while chunk := fh.read(1024 * 1024): h.update(chunk)
                            key = path.suffix.lower()[1:] + "-" + h.hexdigest()
                    current[stamp] = key
                    if key in docs:
                        duplicates += 1
                        continue
                    name, refs = annotations.get(key.split("-", 1)[1], ("", ()))
                    facets = tuple((relative.parts[i] if i < len(relative.parts) - 1 else default)
                                   for i, default in enumerate(("未分類", "未指定機型", "其他")))
                    docs[key] = Entry(key, path, relative.as_posix(), st.st_size, st.st_mtime_ns // 1000000, facets, refs, name)
                except (OSError, RuntimeError):
                    continue
            self.seen, self.docs, self.scanned, self.duplicates = current, docs, time.monotonic(), duplicates
            self.folders = tuple(folders)
            return self.docs

    def get(self, key):
        # Revalidate the actual file identity. A moved/replaced/deleted path is never served as stale content.
        self.scan(force=True)
        return self.docs.get(key)
