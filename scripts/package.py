#!/usr/bin/env python3
"""Package the Whorl extension as a reproducible XPI.

The one packaging implementation for every platform: scripts/package.sh and
scripts/package.ps1 both run this script, so the same source gives a
byte-identical XPI on Linux, macOS and Windows - by construction, not by
aligning different zip tools.

Writes dist/whorl-<version>.xpi, a ZIP archive with the files of src/ at its
root, the version taken from src/manifest.json.

Sources of non-determinism and how they are fixed:
  - entry times    -> the date of that version in CHANGELOG.md
                      ("## 1.0.11 (November 22, 2026)"), 00:00:00; a version
                      without a dated heading gets 1980-01-01, the earliest
                      time a ZIP entry can carry
  - entry order    -> the explicit, sorted FILES list below
  - attributes     -> made on Unix, mode 0644, no extra fields, no comment
  - line endings   -> taken as committed (.gitattributes pins LF); a CR in a
                      text file is refused rather than packed
  - compression    -> none (stored): deflate output is not stable across
                      compressor builds (classic zlib and zlib-ng emit
                      different, equally valid bytes), and the add-on is small

Python 3.8+, standard library only.
"""

import datetime
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path

# Fixed, sorted entry order: paths inside the XPI, relative to src/. Every
# file in src/ must be listed and every listed file must exist, so a file
# added to the extension cannot be left out of the package and a stray local
# file (an editor backup, .DS_Store) cannot slip into it.
FILES = [
    "background.js",
    "compose-script.js",
    "compose-styles.css",
    "contacts.js",
    "icon-16.png",
    "icon-32.png",
    "icon-48.png",
    "icon-96.png",
    "manifest.json",
    "options.css",
    "options.html",
    "options.js",
]

TEXT_SUFFIXES = {".css", ".html", ".js", ".json"}

UNDATED = datetime.date(1980, 1, 1)

# "## 1.0.11 (November 22, 2026)". Month names are matched here rather than
# with strptime("%B"), which depends on the locale.
MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]
HEADING = re.compile(r"^## (?P<version>\d+\.\d+\.\d+) \((?P<month>[A-Za-z]+) (?P<day>\d{1,2}), (?P<year>\d{4})\)\s*$", re.M)


def fail(message):
    print("package: " + message, file=sys.stderr)
    sys.exit(1)


def read_version(src: Path) -> str:
    version = json.loads((src / "manifest.json").read_text(encoding="utf-8"))["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        fail("manifest.json version %r is not X.Y.Z" % version)
    return version


def read_date(changelog: Path, version: str):
    """The date of the version in CHANGELOG.md, or None when it has none."""
    for m in HEADING.finditer(changelog.read_text(encoding="utf-8")):
        if m.group("version") != version:
            continue
        if m.group("month") not in MONTHS:
            fail("CHANGELOG.md: unknown month %r in the heading of %s" % (m.group("month"), version))
        try:
            return datetime.date(int(m.group("year")), MONTHS.index(m.group("month")) + 1, int(m.group("day")))
        except ValueError as e:
            fail("CHANGELOG.md: bad date in the heading of %s: %s" % (version, e))
    return None


def check_file_list(src: Path):
    present = sorted(p.relative_to(src).as_posix() for p in src.rglob("*") if p.is_file())
    if FILES != sorted(FILES):
        fail("FILES in scripts/package.py is not sorted")
    missing = sorted(set(FILES) - set(present))
    extra = sorted(set(present) - set(FILES))
    if missing:
        fail("listed in FILES but not in src/: " + ", ".join(missing))
    if extra:
        fail("in src/ but not in FILES (add it to FILES in scripts/package.py, or delete it): " + ", ".join(extra))


def build_xpi(src: Path, date: datetime.date) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as xpi:
        for name in FILES:
            data = (src / name).read_bytes()
            if Path(name).suffix in TEXT_SUFFIXES and b"\r" in data:
                fail("%s has CR line endings; check it out with LF (see .gitattributes)" % name)
            info = zipfile.ZipInfo(name, date_time=(date.year, date.month, date.day, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED
            # Python records the platform it runs on here (0 on Windows,
            # 3 elsewhere): fix it, together with Unix permissions 0644
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            xpi.writestr(info, data)
    return buf.getvalue()


def main():
    root = Path(__file__).resolve().parent.parent
    src = root / "src"
    version = read_version(src)
    date = read_date(root / "CHANGELOG.md", version)
    check_file_list(src)

    data = build_xpi(src, date or UNDATED)
    out = root / "dist" / ("whorl-%s.xpi" % version)
    out.parent.mkdir(exist_ok=True)
    out.write_bytes(data)

    print("%s  %s" % (hashlib.sha256(data).hexdigest(), out.relative_to(root).as_posix()))
    if date:
        print("package: version %s, dated %s" % (version, date.isoformat()))
    else:
        print("package: version %s has no dated heading in CHANGELOG.md; entries dated %s"
              % (version, UNDATED.isoformat()))


if __name__ == "__main__":
    main()
