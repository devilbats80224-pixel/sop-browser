"""Read-only, local content index; no network calls or imported file execution."""
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from threading import RLock
from urllib.parse import urlsplit
import json
import os
import stat
import re
import time

TEXT_SUFFIXES = frozenset({".txt", ".md", ".csv", ".tsv", ".log", ".json", ".xml", ".yaml", ".yml"})
MAX_TEXT_BYTES = 2 * 1024 * 1024
RENDERABLE = {".pdf", ".docx", ".pptx", ".xlsx"} | TEXT_SUFFIXES
LIST_ONLY = frozenset({".doc", ".ppt", ".xls", ".rtf", ".odt", ".ods", ".odp", ".docm", ".pptm", ".xlsm", ".pages", ".numbers", ".epub"})
SUPPORTED = RENDERABLE | LIST_ONLY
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
    stat: object
    preview: str = "ready"

    def public(self):
        return dict(id=self.key, name=self.title or self.path.stem, filename=self.path.name,
                    path=self.relative, preview=self.preview, size=self.size, modified=self.mtime, kind=self.path.suffix[1:].lower(),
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

    def open_file(self, path, expected=None):
        return path.open("rb")

    def paths(self):
        return self.root.rglob("*")

    def accepted(self, st):
        return True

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
            for path in sorted(self.paths()):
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
                    if not self.accepted(st):
                        continue
                    suffix = path.suffix.lower()
                    cap = MAX_TEXT_BYTES if suffix in TEXT_SUFFIXES else MAX_BYTES
                    status = ("text-limit" if suffix in TEXT_SUFFIXES else "size-limit") if st.st_size > cap else "empty" if not st.st_size else "ready"
                    if suffix in LIST_ONLY:
                        status = "unsupported"
                    if status != "ready":
                        key = "meta-" + sha256(os.fsencode(relative.as_posix())).hexdigest()
                    else:
                        stamp = (suffix, st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
                        key = self.seen.get(stamp)
                        if not key:
                            with self.open_file(path, st) as fh:
                                h = sha256()
                                while chunk := fh.read(1024 * 1024): h.update(chunk)
                                key = suffix[1:] + "-" + h.hexdigest()
                        current[stamp] = key
                    if key in docs:
                        duplicates += 1
                        continue
                    name, refs = annotations.get(key.split("-", 1)[1], ("", ())) if status == "ready" else ("", ())
                    facets = tuple((relative.parts[i] if i < len(relative.parts) - 1 else default)
                                   for i, default in enumerate(("未分類", "未指定機型", "其他")))
                    docs[key] = Entry(key, path, relative.as_posix(), st.st_size, st.st_mtime_ns // 1000000, facets, refs, name, st, status)
                except (OSError, RuntimeError):
                    continue
            self.seen, self.docs, self.scanned, self.duplicates = current, docs, time.monotonic(), duplicates
            self.folders = tuple(folders)
            return self.docs

    def get(self, key):
        # Revalidate the actual file identity. A moved/replaced/deleted path is never served as stale content.
        self.scan(force=True)
        return self.docs.get(key)


class ConfinedCatalog(Catalog):
    """LAN reads hold a pinned root and never follow symlinks at any level."""
    def __init__(self, root, smb_mount_root=None):
        if (not hasattr(os, "O_NOFOLLOW") or not hasattr(os, "O_DIRECTORY")
                or os.open not in os.supports_dir_fd or os.scandir not in os.supports_fd):
            raise ValueError("Private LAN mode requires macOS/Linux descriptor-relative reads")
        root = Path(root)
        if not root.is_absolute() or root.resolve(strict=True) != root:
            raise ValueError("Private LAN requires a canonical absolute library path")
        self.mount = self.mount_identity = None
        if smb_mount_root is not None:
            mount = Path(smb_mount_root)
            if (not mount.is_absolute() or not root.is_relative_to(mount) or
                    not mount.is_dir() or mount.resolve(strict=True) != mount or not os.path.ismount(mount)):
                raise ValueError("Expected an explicit active mount point containing the library")
            st = mount.stat(follow_symlinks=False)
            self.mount, self.mount_identity = mount, (st.st_dev, st.st_ino)
        super().__init__(root)
        self.anchor = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        st = os.fstat(self.anchor)
        self.identity = st.st_dev, st.st_ino

    def close(self):
        os.close(self.anchor)

    def paths(self):
        def visit(dirfd, path):
            with os.scandir(dirfd) as entries:
                for entry in entries:
                    if entry.name.startswith((".", "~$")) or (path == self.root and entry.name in {"__MACOSX", "node_modules"}):
                        continue
                    child = path / entry.name
                    try:
                        st = entry.stat(follow_symlinks=False)
                        if st.st_dev != self.identity[0]:
                            continue
                        if stat.S_ISDIR(st.st_mode):
                            opened = os.open(entry.name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dirfd)
                            try:
                                current = os.fstat(opened)
                                if (current.st_dev, current.st_ino) != (st.st_dev, st.st_ino):
                                    continue
                                yield child
                                yield from visit(opened, child)
                            finally:
                                os.close(opened)
                        elif stat.S_ISREG(st.st_mode) and entry.name.lower().endswith(tuple(SUPPORTED)):
                            yield child
                    except OSError:
                        continue
        return visit(self.anchor, self.root)

    def accepted(self, st):
        return st.st_nlink == 1 and st.st_dev == self.identity[0]

    def scan(self, force=False):
        # Do not disclose a fallback directory or a replacement mount.
        if self.mount is not None:
            if not os.path.ismount(self.mount):
                raise OSError("Configured LAN mount no longer present")
            st = self.mount.stat(follow_symlinks=False)
            if (st.st_dev, st.st_ino) != self.mount_identity:
                raise OSError("Configured LAN mount changed")
        st = self.root.stat(follow_symlinks=False)
        if not stat.S_ISDIR(st.st_mode) or (st.st_dev, st.st_ino) != self.identity:
            raise OSError("LAN library root changed")
        return super().scan(force)

    def open_file(self, path, expected=None):
        parts = path.relative_to(self.root).parts
        directory = os.dup(self.anchor)
        fd = None
        try:
            for part in parts[:-1]:
                child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
                os.close(directory)
                directory = child
            fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
            st = os.fstat(fd)
            if not stat.S_ISREG(st.st_mode) or not self.accepted(st) or not 0 < st.st_size <= MAX_BYTES:
                raise OSError("File is not a confined regular document")
            if expected is not None and (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns) != (
                    expected.st_dev, expected.st_ino, expected.st_size, expected.st_mtime_ns, expected.st_ctime_ns):
                raise OSError("Document changed while opening")
            stream = os.fdopen(fd, "rb")
            fd = None
            return stream
        finally:
            if fd is not None:
                os.close(fd)
            os.close(directory)
