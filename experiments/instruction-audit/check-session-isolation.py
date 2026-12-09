"""Verify separate model sessions against the retained worker and blind-packet hashes."""
import argparse
import csv
import hashlib
import io
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
LEDGER = HERE / 'session-isolation.tsv'
FIELDS = ('task', 'role', 'model', 'session_sha256', 'private_response_sha256', 'packet_sha256')


def digest(body):
    return hashlib.sha256(body).hexdigest()


def read_table(path):
    with path.open() as stream:
        return list(csv.DictReader(stream, delimiter='\t'))


def packets(task):
    path = 'strict/scorecard.json' if task == 'calendar' else 'skill-links-trial/scorecard.json'
    card = json.loads((HERE / path).read_bytes())
    if task == 'calendar':
        return {r['blind']: r['judgeInputSha256'] for r in card['rows']}
    return {r['blind']: r['judgeInputHash'] for r in card['entries']}


def collect(task, directory, retained):
    rows = []

    def add(role, event, raw, packet='-'):
        if event['type'] != 'result' or event['is_error']:
            raise ValueError('Missing successful provider result')
        model, = event['modelUsage']
        rows.append((task, role, model, digest(event['session_id'].encode()), digest(raw), packet))

    for path in (directory / 'records').glob('*.jsonl'):
        raw = path.read_bytes()
        if digest(raw) in retained:
            add('worker', json.loads(raw.splitlines()[-1]), raw)
    for blind, packet_hash in packets(task).items():
        folder = directory / 'grades' / blind
        payload = (folder / 'judge-input.txt').read_bytes()
        if digest(payload) != packet_hash or any(key in payload for key in (blind.encode(), str(directory).encode())):
            raise ValueError('Judge packet differs or names the trial')
        if re.search(rb'\b[0-9a-f]{40}\b|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-|/tmp/puni-|feat/website-hardening-request-release', payload):
            raise ValueError('Judge packet contains repository, session or checkout identity')
        path = folder / ('judge-response.json' if task == 'calendar' else 'judge-response-private.jsonl')
        raw = path.read_bytes()
        if task == 'calendar':
            event = json.loads(raw)
        else:
            events = [json.loads(line) for line in raw.splitlines()]
            event = events[-1]
            if any(part.get('type') == 'tool_use' for e in events if e['type'] == 'assistant'
                   for part in e['message']['content']):
                raise ValueError('Unexpected external judge tool use')
        add('judge', event, raw, packet_hash)
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--trials', type=Path, nargs=2, metavar=('CALENDAR', 'CHECKER'))
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    workers = read_table(HERE / 'context-usage.tsv')
    if args.write and not args.trials:
        parser.error('--write requires retained raw trial folders')
    if args.trials:
        output = io.StringIO()
        writer = csv.writer(output, delimiter='\t', lineterminator='\n')
        writer.writerow(FIELDS)
        for task, directory in zip(('calendar','checker'), args.trials):
            retained = {r['transcript_sha256'] for r in workers if r['task'] == task}
            writer.writerows(sorted(collect(task, directory, retained)))
        if args.write:
            LEDGER.write_text(output.getvalue())
        if output.getvalue() != LEDGER.read_text():
            raise ValueError('Local provider results and receipts disagree')
    rows = read_table(LEDGER)
    if len(rows) != 36 or len({r['session_sha256'] for r in rows}) != 36:
        raise ValueError('Worker or judge session reused')
    for task in ('calendar', 'checker'):
        subjects = [r for r in rows if r['task'] == task and r['role'] == 'worker']
        judges = [r for r in rows if r['task'] == task and r['role'] == 'judge']
        if {r['private_response_sha256'] for r in subjects} != {
                r['transcript_sha256'] for r in workers if r['task'] == task}:
            raise ValueError('Worker roster differs')
        # More than one failed submission may present the same unmodified artifact to independent judges.
        if sorted(r['packet_sha256'] for r in judges) != sorted(packets(task).values()):
            raise ValueError('Judge packet roster differs')
        if {r['model'] for r in subjects} != {'claude-sonnet-5-5'} or {
                r['model'] for r in judges} != {'claude-opus-5-5'}:
            raise ValueError('Unexpected trial model')
    print('Verified 18 distinct worker sessions and 18 additional judge sessions across both tasks.')


if __name__ == '__main__':
    main()
