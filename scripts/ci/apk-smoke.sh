#!/usr/bin/env bash
# Installs the APK on a fresh emulator and waits for the sign-in screen (#290).
# Only for a GitHub runner (x86_64 with KVM and the Android SDK).
set -euo pipefail

apk="$1"
image='system-images;android-35;google_apis;x86_64'
sdk="$ANDROID_HOME"
adb="$sdk/platform-tools/adb"
mkdir -p smoke

echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' |
  sudo tee /etc/udev/rules.d/99-kvm4all.rules > /dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

# `yes` ends with SIGPIPE, which pipefail would report as a failure.
(yes || true) | "$sdk/cmdline-tools/latest/bin/sdkmanager" --install "$image" emulator > /dev/null
echo no | "$sdk/cmdline-tools/latest/bin/avdmanager" create avd -n smoke -k "$image" --force

"$sdk/emulator/emulator" -avd smoke -no-window -no-audio -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect > smoke/emulator.log 2>&1 &
emulator_pid=$!
trap '"$adb" logcat -d > smoke/logcat.txt 2>&1 || true; kill "$emulator_pid" 2>/dev/null || true' EXIT

timeout 300 "$adb" wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
"$adb" install "$apk"
"$adb" shell am start -W -n com.posagil.app/.MainActivity

for attempt in $(seq 1 30); do
  "$adb" shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  "$adb" exec-out cat /sdcard/ui.xml > smoke/ui.xml 2> /dev/null || true
  if grep -q 'Inicia sesión con tu cuenta de la web' smoke/ui.xml; then
    "$adb" exec-out screencap -p > smoke/inicio-de-sesion.png
    echo 'La app arrancó y muestra el inicio de sesión.'
    exit 0
  fi
  sleep 4
done

"$adb" exec-out screencap -p > smoke/pantalla.png
"$adb" logcat -d | grep -E 'ReactNative|AndroidRuntime|com\.posagil' | tail -60
echo '::error::La app no llegó a la pantalla de inicio de sesión'
exit 1
