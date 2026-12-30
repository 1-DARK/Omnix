#!/usr/bin/env bash
# Exercise the release download, signature check, and Android's real installer UI.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:?Set ANDROID_HOME}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out"/{assets,classes,dex}

cat > "$out/candidate.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="app.omnix.viewer" android:versionCode="999999" android:versionName="99.0.0">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
    <application android:label="Omnix" android:hasCode="false"/>
</manifest>
XML
cat > "$out/instrumentation.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.omnix.updatecheck">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
    <application android:label="Omnix updater tests"/>
    <instrumentation android:name=".UpdateInstallTest" android:targetPackage="app.omnix.viewer"/>
</manifest>
XML
sign() {
    "$tools/apksigner" sign --ks "${OMNIX_KEYSTORE:?Set CI signing key}" --ks-pass env:OMNIX_PASSWORD --out "$2" "$1"
}
"$tools/aapt2" link -I "$platform" --manifest "$out/candidate.xml" -o "$out/candidate.apk"
"$tools/zipalign" -f 4 "$out/candidate.apk" "$out/candidate-aligned.apk"
sign "$out/candidate-aligned.apk" "$out/assets/candidate.apk"
cp tests/fixtures/route.{xls,xlsx,ppt,pptx,odp} "$out/assets/"
"$tools/aapt2" link -I "$platform" --manifest "$out/instrumentation.xml" -A "$out/assets" -o "$out/instrumentation.apk"
javac --release 8 -classpath "$platform" -d "$out/classes" android/tests/UpdateInstallTest.java
"$tools/d8" --lib "$platform" --min-api 26 --output "$out/dex" "$out"/classes/app/omnix/updatecheck/*.class
(cd "$out/dex" && zip -q ../instrumentation.apk classes.dex)
"$tools/zipalign" -f 4 "$out/instrumentation.apk" "$out/instrumentation-aligned.apk"
sign "$out/instrumentation-aligned.apk" "$out/test.apk"
adb install "$out/test.apk"
adb shell appops set app.omnix.viewer REQUEST_INSTALL_PACKAGES allow
adb shell am instrument -w -r app.omnix.updatecheck/.UpdateInstallTest | tee update-test.txt
grep -q '^INSTRUMENTATION_CODE: -1' update-test.txt
