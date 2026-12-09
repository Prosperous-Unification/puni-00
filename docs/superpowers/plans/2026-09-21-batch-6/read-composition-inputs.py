"""Extract the numbered files consumed by one September composition rehearsal."""

from collections import Counter
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile


def extract(packet: Path, destination: Path) -> str:
    if not packet.is_file():
        raise FileNotFoundError(packet)
    archive = Path(__file__).with_name("composition-plan-inputs.zip").read_bytes()
    # Proof: without the digest check, an appended byte passed ZIP decoding and replaced the existing patch.
    if sha256(archive).hexdigest() != "b7d4a2804aa3ca9d564fc6c34110e199603d831b54cb7499c053acb684cadb75":
        raise ValueError("Composition fixture digest differs")
    with ZipFile(BytesIO(archive)) as inputs:
        members = [Path(name) for name in inputs.namelist() if Path(name).parent == Path(packet.stem)]
        if not members:
            raise ValueError(f"No composition fixtures for {packet.name}")
        for member in members:
            (destination / member.name).write_bytes(inputs.read(member.as_posix()))
    counts = Counter(member.suffix for member in members)
    return f"diffs={counts['.patch']} listings={counts['.listing']}"


if __name__ == "__main__":
    packet_path, output_directory = sys.argv[1:]
    print(extract(Path(packet_path), Path(output_directory)))
