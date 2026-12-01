#!/usr/bin/env bash
# Publish one job's results to the "qa-results" branch: runs/<run id>/...
# Usage: publish.sh <job> <out-dir>. Several jobs publish in parallel, so pushes are retried.
set -uo pipefail
JOB="$1"; OUT="$(cd "${2:-out}" 2>/dev/null && pwd || (mkdir -p "${2:-out}" && cd "${2:-out}" && pwd))"
RUN_ID="${QA_RUN_ID:?QA_RUN_ID missing}"
KEEP="${QA_KEEP_RUNS:-15}"   # older runs are deleted automatically
REMOTE="${QA_REMOTE:-https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git}"  # QA_REMOTE: local testing only

# Always leave a result file so the toolkit can show what happened.
if [ ! -f "$OUT/$JOB.json" ]; then
  printf '{"job":"%s","runId":"%s","shots":[],"error":"This job failed before writing results. Open the run on GitHub for the log."}\n' "$JOB" "$RUN_ID" > "$OUT/$JOB.json"
fi

for attempt in 1 2 3 4 5 6 7 8; do
  WORK="$(mktemp -d)"
  if git clone -q --depth 1 --branch qa-results "$REMOTE" "$WORK" 2>/dev/null; then
    cd "$WORK"
  else
    cd "$WORK" && git init -q && git checkout -q --orphan qa-results && git remote add origin "$REMOTE"
    printf '# QA Toolkit results\nScreenshots from the Cross-Browser tab. Managed automatically; old runs are deleted.\n' > README.md
  fi
  git config user.name "qa-toolkit-bot"
  git config user.email "qa-toolkit-bot@users.noreply.github.com"
  mkdir -p "runs/$RUN_ID"
  cp -R "$OUT"/. "runs/$RUN_ID/"
  ls -1 runs | sort -r | tail -n +"$((KEEP + 1))" | while read -r old; do git rm -rq "runs/$old"; done
  git add -A
  git commit -qm "QA results $RUN_ID ($JOB)" || { echo "Nothing to publish"; exit 0; }
  if git push -q origin qa-results; then echo "Published $JOB for $RUN_ID"; exit 0; fi
  echo "Push rejected (another job published first), retrying…"
  cd / && rm -rf "$WORK"
  sleep $(( (RANDOM % 4) + attempt * 2 ))
done
echo "Could not publish results" >&2
exit 1
