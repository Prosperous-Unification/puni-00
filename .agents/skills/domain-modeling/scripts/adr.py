"""Create or check numbered architecture decisions in a POSIX checkout."""

import argparse
import fcntl
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

FILENAME = re.compile(r"([0-9]{4})-(.+)\.md")


def decisions(directory):
    records = []
    for entry in sorted(directory.iterdir()):
        if entry.suffix != ".md" or entry.name == "README.md":
            continue
        match = FILENAME.fullmatch(entry.name)
        if not match or not entry.is_file():
            raise ValueError(f"{entry}: expected NNNN-slug.md decision file")
        expected = len(records) + 1
        if int(match[1]) != expected:
            raise ValueError(f"{entry}: expected ADR number {expected:04d}")
        records.append(match[2])
    return records


def create(directory, slug, body):
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
        raise ValueError("use a lowercase, hyphen-separated slug")
    if not body.strip():
        raise ValueError("supply the decision Markdown on stdin")
    directory.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        # The kernel releases this directory lock if the authoring process exits.
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        existing = decisions(directory)
        if slug in existing:
            raise ValueError(f"{directory}: decision slug already exists: {slug}")
        if len(existing) >= 9999:
            raise ValueError(f"{directory}: four-digit ADR numbers exhausted")
        destination = directory / f"{len(existing) + 1:04d}-{slug}.md"
        with TemporaryDirectory(dir=directory) as staging:
            draft = Path(staging) / "draft"
            draft.write_bytes(body)
            # Publish the complete body without replacing a concurrent author's file.
            os.link(draft, destination)
        return destination
    finally:
        os.close(descriptor)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)
    check = subcommands.add_parser("check")
    check.add_argument("directories", type=Path, nargs="+")
    new = subcommands.add_parser("new")
    new.add_argument("directory", type=Path)
    new.add_argument("slug")
    args = parser.parse_args()
    if args.command == "check":
        for directory in args.directories:
            decisions(directory)
    else:
        print(create(args.directory, args.slug, sys.stdin.buffer.read()))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        sys.exit(str(error))
