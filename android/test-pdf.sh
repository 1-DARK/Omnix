#!/usr/bin/env bash
# Exercise Android's intent resolver and temporary content grants on a clean emulator.
set -euo pipefail
adb install Omnix-Android.apk
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard

check_document() {
  local action="$1" format="$2" mime="$3" file="$4" expected="$5"
  local name="External-$action.$format" collection=content://media/external/downloads id uri
  adb shell content insert --uri "$collection" --bind "_display_name:s:$name" --bind "mime_type:s:$mime"
  id=$(adb shell content query --uri "$collection" --projection _id:_display_name | grep -F "$name" | sed -E 's/.*_id=([0-9]+).*/\1/' | tail -1)
  [[ "$id" =~ ^[0-9]+$ ]]
  uri="$collection/$id"
  adb shell -T content write --uri "$uri" < "$file"
  local args=(-a "android.intent.action.$action" -t "$mime" -p app.omnix.viewer)
  if [[ "$action" = VIEW ]]; then
    args+=(-c android.intent.category.DEFAULT)
  fi
  adb shell cmd package resolve-activity --brief "${args[@]}" -d "$uri" | grep -F 'app.omnix.viewer/.MainActivity'
  args+=(-d "$uri" --grant-read-uri-permission)
  if [[ "$action" = SEND ]]; then
    args+=(--eu android.intent.extra.STREAM "$uri")
  fi
  adb shell am start -W "${args[@]}" | tee result.txt
  ! grep -q 'Error:' result.txt
  for i in {1..15}; do
    adb shell uiautomator dump /sdcard/screen.xml || continue
    adb exec-out cat /sdcard/screen.xml > screen.xml
    if grep -Fq "$name" screen.xml && grep -Eq "$expected" screen.xml; then break; fi
    sleep 1
  done
  adb exec-out screencap -p > "$action-$format.png"
  grep -Fq "$name" screen.xml
  grep -Eq "$expected" screen.xml
}

pdf='public/examples/South Island guide.pdf'
docx='public/examples/Travel brief.docx'
docx_mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
for action in VIEW SEND; do
  check_document "$action" pdf application/pdf "$pdf" 'Page 1 / 3|Lake Tekapo'
  check_document "$action" docx "$docx_mime" "$docx" 'Travel brief'
done
