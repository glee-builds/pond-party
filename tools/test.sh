#!/bin/sh
# Runs every tests/*.test.js with Node if it is installed, else with macOS's built-in jsc.
cd "$(dirname "$0")/.." || exit 1
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
fail=0
for f in tests/*.test.js; do
  echo "== $f"
  if command -v node >/dev/null 2>&1; then node "$f" || fail=1
  else "$JSC" -m "$f" || fail=1
  fi
done
exit $fail
