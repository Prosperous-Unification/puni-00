def observed_test:
  .failedTests[0] | sub(" \\[([0-9]+(\\.[0-9]+)?)(ms|s)\\]$"; "");

def digest:
  type == "string" and test("^[0-9a-f]{64}$");

def roster:
  [(["P",45], ["J",37], ["C",2]) as [$prefix,$count] |
    range(1; $count + 1) | $prefix + (("0" + tostring)[-2:])];

(.sourcePins | with_entries(.key |= sub("^tools/tool-fleet/src/"; ""))) as $pins
| if ($pins | keys) != ["registry-journal-cli.ts", "registry-journal.test.ts", "registry-journal.ts", "registry-policy.test.ts", "registry-policy.ts"]
     or any($pins[]; digest | not)
  then error("incomplete source pins") else . end
# Proof: sorting before comparison accepted a swapped pair of observations.
| if [.faults[].name | split(" ")[0]] != roster then error("incomplete fault roster") else . end
| .faults[]
# Proof: omitting the exit or restoration comparison admitted its corrupted proof record.
| if .exit != 1 or .sourceSha256 != $pins[.filename] or (.sourceSha256 | digest | not)
     or .sourceSha256Before != $pins or .sourceSha256After != $pins
     or (.failedTests | type != "array" or length == 0)
     or any(.failedTests[]; type != "string" or length == 0)
  then error("incomplete recorded observation for " + .name) else . end
| [.name, .filename, observed_test, .exit] | @tsv
