#!/usr/bin/env bash
# Exercise Android's intent resolver and temporary content grants on a clean emulator.
set -euo pipefail
adb install Omnix-Android.apk
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard

check_document() {
  local action="$1" format="$2" mime="$3" file="$4" expected="$5"
  local name="External-$action.$format" collection=content://media/external/downloads id uri
  # Pending entries aren't rescanned or removed while the fixture is empty.
  adb shell content insert --uri "$collection" --bind "_display_name:s:$name" --bind "mime_type:s:$mime" --bind is_pending:i:1
  id=$(adb shell content query --uri "$collection?includePending=1" --projection _id:_display_name | grep -F "$name" | sed -E 's/.*_id=([0-9]+).*/\1/' | tail -1)
  [[ "$id" =~ ^[0-9]+$ ]]
  uri="$collection/$id"
  adb shell -T content write --uri "$uri" < "$file"
  adb shell content update --uri "$uri" --bind is_pending:i:0
  adb shell -T content read --uri "$uri" | cmp "$file" -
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

pdf='tests/fixtures/South Island guide.pdf'
docx='tests/fixtures/Travel brief.docx'
docx_mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
for action in VIEW SEND; do
  check_document "$action" pdf application/pdf "$pdf" 'Page 1 / 3|Lake Tekapo'
  check_document "$action" docx "$docx_mime" "$docx" 'Travel brief'
done

wait_for_screen() {
  local pattern="$1"
  for i in {1..8}; do
    adb shell uiautomator dump /sdcard/screen.xml || continue
    adb exec-out cat /sdcard/screen.xml > screen.xml
    if grep -Eq "$pattern" screen.xml; then return; fi
    sleep 1
  done
  echo "Screen did not match: $pattern" >&2
  return 1
}

tap_label() {
  local label="$1" x y
  wait_for_screen "(text|content-desc)=\"$label\""
  read -r x y < <(python3 - "$label" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

label = sys.argv[1]
for node in ET.parse("screen.xml").iter("node"):
    if label in (node.get("text"), node.get("content-desc")):
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
        if x2 > x1 and y2 > y1:
            print((x1 + x2) // 2, (y1 + y2) // 2)
            sys.exit(0)
sys.exit(1)
PY
  )
  adb shell input tap "$x" "$y"
}

# The actions must reach Android's own UI from a real, temporarily granted file.
for action_label in 'Share file' 'Save as' 'Print current page'; do
  tap_label 'File actions'
  tap_label "$action_label"
  case "$action_label" in
    'Share file') wait_for_screen 'package="[^"]*intentresolver"|resource-id="android:id/chooser_[^"]*"' ;;
    'Save as') wait_for_screen 'package="[^"]*documentsui"' ;;
    'Print current page') wait_for_screen 'package="[^"]*printspooler"' ;;
  esac
  adb shell input keyevent KEYCODE_BACK
done

# Wait for Omnix to regain focus after closing the system print dialog.
wait_for_screen '(text|content-desc)="File actions"'
# Start slightly inside the screen edge, away from Android's own back gesture.
size=$(adb shell wm size | grep -Eo '[0-9]+x[0-9]+' | tail -1)
width=${size%x*}
height=${size#*x}
adb shell input swipe "$((width * 11 / 100))" "$((height / 2))" "$((width / 2))" "$((height / 2))" 350
wait_for_screen '(text|content-desc)="Close sidebar"'
adb shell input swipe "$((width * 42 / 100))" "$((height / 2))" "$((width * 10 / 100))" "$((height / 2))" 350
wait_for_screen '(text|content-desc)="File actions"'
! grep -Eq '(text|content-desc)="Close sidebar"' screen.xml
