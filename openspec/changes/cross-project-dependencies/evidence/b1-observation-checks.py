"""Compare the B1 observation report's selectors with a restored Bun JUnit run."""
import argparse
import csv
from pathlib import Path
import re
import sys
from xml.etree import ElementTree

# The count is the number of failures the B1 report recorded under each fault.
# Several faults deliberately used the same broad selector.
OBSERVATION = "tools/tool-deploy/src/k8s/dependency-observation.test.ts"
ADAPTER = "tools/tool-deploy/src/k8s/execute-adapter.test.ts"
PREFLIGHT = "tools/tool-remote-scripts/src/lib/dependency-preflight.test.ts"
MALFORMED_CAPABILITY = "refuses independent malformed capability"

CHECKS = (
    ("effective-pod-spec", OBSERVATION, "observation refuses (job-command|pod-command|pod-image|volume|env|security|fs-group|sidecar|init|ephemeral|device|token|service-account|node-selector|env-from)$|store refuses (recursive-spec|source-writable)$", 17),
    ("job-uid", OBSERVATION, "observation refuses job-uid$", 1),
    ("pod-uid", OBSERVATION, "observation refuses pod-uid$", 1),
    ("fresh-create-only", OBSERVATION, "observation refuses stale$", 1),
    ("post-log-readback", OBSERVATION, "observation refuses (pod-uid|after-logs)$", 2),
    ("pod-owner", OBSERVATION, "observation refuses owner$", 1),
    ("task-image-digest", OBSERVATION, "observation refuses image-id$", 1),
    ("task-exit", OBSERVATION, "observation refuses failed$", 1),
    ("task-reason", OBSERVATION, "observation refuses termination-reason$", 1),
    ("runtime-recursive-readonly", OBSERVATION, "store refuses (recursive-status|readonly-status|missing-mount-status)$", 3),
    ("owned-pod-cardinality", OBSERVATION, "observation refuses extra-pod$", 1),
    ("workload-labels", OBSERVATION, "observation refuses (job-label|template-label|pod-label)$", 3),
    ("job-status-failure", OBSERVATION, "observation refuses job-failed$", 1),
    ("job-status-conditions", OBSERVATION, "observation refuses job-failed-condition$", 1),
    ("job-count-validation", OBSERVATION, "observation refuses job-count$", 1),
    ("exact-manifest-fields", OBSERVATION, "observation refuses (job-protocol|job-kind|job-name|job-namespace|job-selector|job-deadline|pod-namespace|status-image|status-name|restarts)$", 10),
    ("required-record-evidence", OBSERVATION, "observation refuses (status|job-status|termination)$", 3),
    ("required-string-identities", OBSERVATION, "observation refuses (job-uid-missing|pod-uid-missing|pod-name-missing)$", 3),
    ("job-completion-evidence", OBSERVATION, "observation refuses job-incomplete$", 1),
    ("bounded-stdout", OBSERVATION, "observation refuses oversize$", 1),
    ("capability-protocol", PREFLIGHT, MALFORMED_CAPABILITY, 2),
    ("capability-version", PREFLIGHT, MALFORMED_CAPABILITY, 2),
    ("capability-role", PREFLIGHT, MALFORMED_CAPABILITY, 2),
    ("capability-closed-keys", PREFLIGHT, MALFORMED_CAPABILITY, 2),
    ("capability-duplicates", PREFLIGHT, MALFORMED_CAPABILITY, 2),
    ("capability-semantics", PREFLIGHT, MALFORMED_CAPABILITY, 2),
    ("omit-previous-invocation", ADAPTER, "independently invokes equal images", 1),
    ("substitute-candidate-for-previous", ADAPTER, "pins distinct candidate", 1),
    ("omit-source-wal", OBSERVATION, "exact emitted scanner preserves", 1),
    ("omit-observation-call-deadline", ADAPTER, "refuses independent stalled", 2),
)


def compare(report: Path) -> None:
    root = ElementTree.parse(report).getroot()
    if root.tag != "testsuites" or root.get("name") != "bun test":
        raise ValueError("Expected a Bun JUnit testsuites report")
    cases = list(root.iter("testcase"))
    if len(cases) != int(root.attrib["tests"]):
        raise ValueError("JUnit case inventory disagrees with the declared total")
    records = []
    for check, file, expression, recorded in CHECKS:
        match = re.compile(expression).search
        selected = [case for case in cases
                    if case.attrib["file"] == file and match(case.attrib["name"])]
        if len(selected) < recorded:
            raise ValueError(f"{check}: selected {len(selected)} cases; B1 recorded {recorded} failures")
        for case in selected:
            if any(case.find(kind) is not None for kind in ("error", "failure", "skipped")):
                raise ValueError(f"{check}: selected case did not pass: {case.attrib['name']}")
        records.append((check, file, expression, recorded, len(selected)))
    writer = csv.writer(sys.stdout, delimiter="\t", lineterminator="\n")
    writer.writerow(("omitted_check", "suite", "selector", "b1_reported_failures", "restored_cases"))
    writer.writerows(records)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    compare(parser.parse_args().report)
