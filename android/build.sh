#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:?Set ANDROID_HOME}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out"/{res/drawable-nodpi,classes,dex}
cp src-tauri/icons/android/mipmap-xxxhdpi/ic_launcher.png "$out/res/drawable-nodpi/omnix.png"
"$tools/aapt2" compile --dir "$out/res" -o "$out/res.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml -A dist -o "$out/base.apk" "$out/res.zip"
javac --release 8 -classpath "$platform" -d "$out/classes" android/*.java
"$tools/d8" --lib "$platform" --min-api 26 --output "$out/dex" "$out"/classes/app/omnix/viewer/*.class
(cd "$out/dex" && zip -q ../base.apk classes.dex)
"$tools/zipalign" -f 4 "$out/base.apk" "$out/aligned.apk"
# Preview builds use a temporary signing identity unless a release key is supplied.
if [[ -z "${OMNIX_KEYSTORE:-}" ]]; then
  export OMNIX_KEYSTORE="$out/preview.p12" OMNIX_PASSWORD="$(openssl rand -hex 24)"
  keytool -genkeypair -keystore "$OMNIX_KEYSTORE" -storepass:env OMNIX_PASSWORD -alias omnix -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=Omnix Preview"
fi
apk=Omnix-Android.apk
"$tools/apksigner" sign --ks "$OMNIX_KEYSTORE" --ks-pass env:OMNIX_PASSWORD --out "$apk" "$out/aligned.apk"
"$tools/apksigner" verify --verbose "$apk"
"$tools/aapt" dump badging "$apk" > "$out/manifest.txt"
grep "launchable-activity: name='app.omnix.viewer.MainActivity'" "$out/manifest.txt"
unzip -tq "$apk"
"$tools/aapt" dump xmltree "$apk" AndroidManifest.xml > "$out/tree.txt"
for value in android.intent.action.VIEW android.intent.action.SEND application/pdf application/vnd.openxmlformats-officedocument.wordprocessingml.document android.intent.category.DEFAULT android.permission.REQUEST_INSTALL_PACKAGES app.omnix.viewer.updates; do
    grep -F "$value" "$out/tree.txt"
done
cp "$out/aligned.apk" Omnix-unsigned.apk
