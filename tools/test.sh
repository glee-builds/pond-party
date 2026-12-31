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
# The update button fetches every file in APP_FILES (src/config.js). Make sure none is missing.
echo "== APP_FILES matches the files on disk"
for f in index.html styles.css manifest.webmanifest $(find src -name '*.js' | sort); do
  grep -q "'$f'" src/config.js || { echo "FAIL $f is not in APP_FILES"; fail=1; }
done
for f in $(sed -n "/APP_FILES = \\[/,/\\];/p" src/config.js | sed -n "s/.*'\\(.*\\)'.*/\\1/p"); do
  [ -f "$f" ] || { echo "FAIL APP_FILES lists $f, which does not exist"; fail=1; }
done
exit $fail
