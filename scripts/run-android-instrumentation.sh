#!/bin/sh
set -eu

LOG_FILE="${TMPDIR:-/tmp}/vow-android-instrumentation.log"

chmod +x ./gradlew

if ./gradlew connectedDebugAndroidTest --no-daemon --stacktrace > "$LOG_FILE" 2>&1; then
  cat "$LOG_FILE"
  exit 0
else
  gradle_status=$?
  cat "$LOG_FILE"
fi

if grep -Eqi 'status code 429|HTTP 429|Too Many Requests' "$LOG_FILE"; then
  echo "::warning::Maven Central rate-limited dependency resolution (HTTP 429); retrying Android instrumentation tests once."
  sleep 15
  ./gradlew connectedDebugAndroidTest --no-daemon --stacktrace
else
  echo "::error::Android instrumentation tests failed for a reason other than a Maven Central rate limit."
  exit "$gradle_status"
fi
