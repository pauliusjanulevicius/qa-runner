#!/usr/bin/env bash
# Real iPhone Safari in the iOS Simulator (GitHub Actions macos-latest), 375 x 812 (iPhone 13 mini class).
set -uo pipefail
OUT="${QA_OUT:-out}"; JOB="${QA_JOB:-ios}"; mkdir -p "$OUT"
FILE="iphone-375x812.png"

fail() {
  python3 - "$1" <<PY
import json, os, sys
json.dump({"job": "$JOB", "runId": os.environ.get("QA_RUN_ID", "local"), "url": os.environ.get("QA_URL", ""),
           "shots": [{"browser": "iphone", "label": "iPhone Safari", "engine": "WebKit", "real": True, "size": "375x812",
                      "error": sys.argv[1]}]}, open("$OUT/$JOB.json", "w"), indent=2)
PY
  exit 0
}

RUNTIME=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; r=[x for x in json.load(sys.stdin)['runtimes'] if x.get('isAvailable') and x['name'].startswith('iOS')]; print(r[-1]['identifier'] if r else '')")
[ -n "$RUNTIME" ] || fail "No iOS Simulator runtime is installed on this runner."

UDID=""; DEVICE=""
for TYPE in "iPhone 13 mini" "iPhone 12 mini" "iPhone 11 Pro" "iPhone XS" "iPhone X"; do
  if UDID=$(xcrun simctl create "QA $TYPE" "$TYPE" "$RUNTIME" 2>/dev/null); then DEVICE="$TYPE"; break; fi
done
if [ -z "$UDID" ]; then  # fall back to any available iPhone (may not be 375 wide)
  read -r UDID DEVICE < <(xcrun simctl list devices available -j | python3 -c "
import json,sys
for rt, devs in json.load(sys.stdin)['devices'].items():
    for d in devs:
        if d['name'].startswith('iPhone'): print(d['udid'], d['name']); raise SystemExit")
fi
[ -n "$UDID" ] || fail "Could not create an iPhone simulator."

xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b || fail "The iPhone simulator did not finish booting."
sleep 5
T0=$(python3 -c "import time; print(int(time.time()*1000))")
xcrun simctl openurl "$UDID" "$QA_URL" || fail "Safari could not open the URL."
sleep 25   # let the page load and settle
xcrun simctl io "$UDID" screenshot --type=png "$OUT/$FILE" || fail "Could not take the simulator screenshot."
RUNTIME_NAME=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; print(next(x['name'] for x in json.load(sys.stdin)['runtimes'] if x['identifier']=='$RUNTIME'))")

python3 - <<PY
import json, os
json.dump({"job": "$JOB", "runId": os.environ.get("QA_RUN_ID", "local"), "url": os.environ.get("QA_URL", ""),
  "shots": [{"browser": "iphone", "label": "iPhone Safari", "engine": "WebKit", "real": True, "size": "375x812",
             "file": "$FILE", "kind": "device", "device": "$DEVICE ($RUNTIME_NAME, Simulator)", "version": "$RUNTIME_NAME",
             "dpr": 3, "viewport": {"w": 375, "h": 812},
             # Approximate areas covered by the iOS status bar (top) and Safari's address bar (bottom),
             # in CSS px; the toolkit leaves them out of the comparison.
             "insetTopCss": 50, "insetBottomCss": 110,
             "consoleErrors": [], "failedRequests": [],
             "note": "Real iPhone Safari screenshot of the first screen. Console errors aren't available."}]},
  open("$OUT/$JOB.json", "w"), indent=2)
PY
xcrun simctl shutdown "$UDID" || true
echo "iPhone Safari: ok ($DEVICE, $RUNTIME_NAME)"
