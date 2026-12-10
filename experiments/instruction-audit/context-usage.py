"""Measure the recorded input tokens in the 18 already-graded worker transcripts."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import statistics
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
INPUT = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
FIELDS = ("task", "arm", "transcript_sha256", "model_messages", "first_input",
          "peak_input", "all_input", *INPUT, "output_tokens")


def compressed(name):
    with gzip.open(HERE / name, "rt") as stream:
        return json.load(stream)


def registered():
    calendar = compressed("portable-exposure.json.gz")
    retained, = (r["sessions"] for r in calendar["studies"] if r["name"] == "strict")
    sessions = {r["rawTranscriptSha256"]: ("calendar", r["metadata"]["arm"])
                for r in calendar["sessions"] if r["rawTranscriptSha256"] in retained}
    checker = compressed("skill-links-trial/exposure.json.gz")
    sessions.update({r["recordHash"]: ("checker", r["arm"]) for r in checker["sessions"]})
    if len(sessions) != 18:
        raise ValueError("Expected the 18 original retained transcripts")
    return sessions


def measure(raw, task, arm):
    events = [json.loads(line) for line in raw.splitlines() if line]
    terminal, = (e for e in events if e["type"] == "result")
    messages = {}
    for event in events:
        if event["type"] != "assistant":
            continue
        message = event["message"]
        counts = tuple(message["usage"][k] for k in INPUT)
        if not all(type(n) is int and n >= 0 for n in counts):
            raise ValueError("Invalid input count")
        if messages.setdefault(message["id"], counts) != counts:
            raise ValueError("Inconsistent input counts for one model message")
    totals = tuple(sum(col) for col in zip(*messages.values(), strict=True))
    if totals != tuple(terminal["usage"][k] for k in INPUT):
        raise ValueError("Per-message input differs from the client terminal total")
    by_message = [sum(counts) for counts in messages.values()]
    key = hashlib.sha256(raw).hexdigest()
    receipt = (task, arm, key, len(messages), by_message[0],
            max(by_message), sum(by_message), *totals, terminal["usage"]["output_tokens"])
    return receipt, [(key, n, *counts) for n, counts in enumerate(messages.values(), 1)]


def table(rows, fields):
    out = io.StringIO()
    writer = csv.writer(out, delimiter="\t", lineterminator="\n")
    writer.writerow(fields)
    writer.writerows(sorted(rows))
    return out.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--records", type=Path, nargs=2, metavar=("CALENDAR", "CHECKER"))
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    ledger = HERE / "context-usage.tsv"
    details = HERE / "context-messages.tsv.gz"
    roster = registered()
    if args.records:
        rows, messages = [], []
        for directory in args.records:
            for path in directory.glob("*.jsonl"):
                raw = path.read_bytes()
                key = hashlib.sha256(raw).hexdigest()
                if key in roster:
                    receipt, frames = measure(raw, *roster[key])
                    rows.append(receipt)
                    messages.extend(frames)
        if {r[2] for r in rows} != roster.keys() or len(rows) != len(roster):
            raise ValueError("Retained transcript roster mismatch")
        output = table(rows, FIELDS)
        frames = table(messages, ("transcript_sha256", "sequence", *INPUT)).encode()
        if args.write:
            ledger.write_text(output)
            details.write_bytes(gzip.compress(frames, mtime=0))
        if ledger.read_text() != output or gzip.decompress(details.read_bytes()) != frames:
            raise ValueError("Published token counts differ from the original transcripts")
    elif args.write:
        parser.error("--write requires the raw transcript directories")
    with ledger.open() as stream:
        records = list(csv.DictReader(stream, delimiter="\t"))
    if len(records) != len(roster) or {r["transcript_sha256"]: (r["task"], r["arm"]) for r in records} != roster:
        raise ValueError("Token ledger has different sessions or arm assignments")
    by_session = defaultdict(list)
    with gzip.open(details, "rt") as stream:
        for r in csv.DictReader(stream, delimiter="\t"):
            counts = by_session[r["transcript_sha256"]]
            if len(counts) + 1 != int(r["sequence"]):
                raise ValueError("Missing or repeated model message")
            counts.append(tuple(int(r[k]) for k in INPUT))
    if by_session.keys() != roster.keys():
        raise ValueError("Missing per-message input receipts")
    grouped = defaultdict(list)
    for r in records:
        counts = by_session[r["transcript_sha256"]]
        sums = [sum(frame) for frame in counts]
        observed = (len(counts), sums[0], max(sums), sum(sums),
                    *(sum(col) for col in zip(*counts, strict=True)))
        if observed != tuple(int(r[k]) for k in ("model_messages", "first_input", "peak_input", "all_input", *INPUT)):
            raise ValueError("Total input mismatch")
        grouped[(r["task"], r["arm"])].append(r)
    print("task\tarm\tmedian_first_input\tmedian_peak_input\tmedian_all_input")
    for (task, arm), group in sorted(grouped.items()):
        if len(group) != 3:
            raise ValueError("Expected three replicates per condition")
        print(task, arm, *(statistics.median(int(r[k]) for r in group)
                          for k in ("first_input", "peak_input", "all_input")), sep="\t")


if __name__ == "__main__":
    main()
