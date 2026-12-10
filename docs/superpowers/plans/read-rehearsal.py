"""Print a dated plan's source listing, including its original final newline."""

from pathlib import Path
import sys
from tarfile import open as open_tar
from zipfile import ZipFile

if len(sys.argv) == 2 and sys.argv[1] != "--document":
    with ZipFile(Path(__file__).with_name("rehearsed-typescript.zip")) as archive:
        sys.stdout.buffer.write(archive.read(sys.argv[1]))
elif len(sys.argv) == 3 and sys.argv[1] == "--document":
    with open_tar(Path(__file__).with_name("rehearsed-documents.tar.xz"), "r:xz") as archive:
        member = archive.getmember(sys.argv[2].replace(":", "/", 1))
        if not member.isfile():
            raise ValueError("Expected a regular document: " + member.name)
        with archive.extractfile(member) as document:
            sys.stdout.buffer.write(document.read())
else:
    raise SystemExit("usage: read-rehearsal.py PACKET/LISTING | --document REVISION:PATH")
