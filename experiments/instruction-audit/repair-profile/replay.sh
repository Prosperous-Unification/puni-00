#!/usr/bin/env bash
set -euo pipefail
repository=$(git rev-parse --show-toplevel)
client=$(realpath "$(command -v claude)")
control=$(mktemp -d)
trap 'rm -rf -- "$control"' EXIT
baseline=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["baseline"])' "$repository/experiments/instruction-audit/protocol.json")
for name in domain-modeling grilling; do
  git -C "$repository" show "$baseline:.agents/skills/$name/SKILL.md" > "$control/$name.md"
done
bwrap --unshare-all --die-with-parent --new-session --clearenv \
  --ro-bind /usr /usr --ro-bind /bin /bin --ro-bind /lib /lib --ro-bind /lib64 /lib64 \
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs /home --dir /home/fixture \
  --setenv HOME /home/fixture --setenv PATH /fixture-bin:/bin:/usr/bin --setenv LANG C.UTF-8 \
  --setenv GIT_CONFIG_NOSYSTEM 1 --ro-bind "$client" /fixture-bin/claude \
  --ro-bind "$repository/AGENTS.md" /input/AGENTS.md \
  --ro-bind "$repository/.agents/skills" /input/.agents/skills \
  --ro-bind "$repository/.claude/skills" /input/.claude/skills \
  --ro-bind "$repository/.claude/commands" /input/.claude/commands \
  --ro-bind "$repository/.claude/settings.json" /input/.claude/settings.json \
  --ro-bind "$repository/bin/claude-repair.sh" /input/bin/claude-repair.sh \
  --ro-bind "$repository/experiments/instruction-audit/repair-profile/replay.py" /replay.py \
  --ro-bind "$control" /baseline-skills --chdir /tmp /usr/bin/python3 /replay.py
