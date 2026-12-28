#!/bin/sh
# CI helper: runs a command and, if it fails, also puts the end of its output in an error
# annotation, so the cause can be read from the run's summary page.
log="${RUNNER_TEMP:-/tmp}/run-logged.$$.log"
"$@" > "$log" 2>&1
st=$?
cat "$log"
if [ "$st" -ne 0 ]; then
  msg=$(tail -n 60 "$log" | cut -c1-240 | tr -d '\r' | sed -e 's/%/%25/g' | awk '{printf "%s%%0A", $0}')
  echo "::error title=$(basename "$1") failed (exit $st)::$msg"
fi
exit "$st"
