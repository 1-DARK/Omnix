#!/usr/bin/env bash
# Exercise Android's intent resolver and a temporary content grant on a clean emulator.
set -euo pipefail
adb install Omnix-Android.apk
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
pdf="public/examples/South Island guide.pdf"
for action in VIEW SEND; do
  name="External-$action.pdf"
  collection=content://media/external/downloads
  adb shell content insert --uri "$collection" --bind "_display_name:s:$name" --bind mime_type:s:application/pdf
  id=$(adb shell content query --uri "$collection" --projection _id:_display_name | grep "$name" | sed -E 's/.*_id=([0-9]+).*/\1/' | tail -1)
  [[ "$id" =~ ^[0-9]+$ ]]
  uri="$collection/$id"
  adb shell -T content write --uri "$uri" < "$pdf"
  args=(-a "android.intent.action.$action" -t application/pdf -p app.omnix.viewer --grant-read-uri-permission)
  if [[ "$action" = VIEW ]]; then
    args+=(-d "$uri")
  else
    args+=(--eu android.intent.extra.STREAM "$uri")
  fi
  adb shell am start -W "${args[@]}" | tee result.txt
  grep -q 'app.omnix.viewer/.MainActivity' result.txt
  for i in {1..15}; do
    adb shell uiautomator dump /sdcard/screen.xml || continue
    adb exec-out cat /sdcard/screen.xml > screen.xml
    if grep -q "$name" screen.xml && grep -Eq 'Page 1 / 3|Lake Tekapo' screen.xml; then break; fi
    sleep 1
  done
  adb exec-out screencap -p > "$action.png"
  grep -q "$name" screen.xml
  grep -Eq 'Page 1 / 3|Lake Tekapo' screen.xml
done
