#!/usr/bin/env bash
# Installs an APK on a fresh emulator, opens the app and fails if it closes by itself.
# Usage: android-smoke.sh <apk> <api level> <abi>
set -euo pipefail
apk=$1 api=$2 abi=$3 pkg=com.royc4515.fitcheck
image="system-images;android-$api;google_apis;$abi"
bin="$ANDROID_HOME/cmdline-tools/latest/bin"
export ANDROID_AVD_HOME="$HOME/avd"; mkdir -p "$ANDROID_AVD_HOME"
# The runner's user may not open the virtualisation device until this rule is in place.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null
sudo udevadm control --reload-rules && sudo udevadm trigger --name-match=kvm
yes | "$bin/sdkmanager" --install emulator platform-tools "$image" >/dev/null || true
echo no | "$bin/avdmanager" create avd -f -n smoke -k "$image" -d pixel_6 >/dev/null
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
emulator -avd smoke -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 >/tmp/emulator.log 2>&1 &
timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done' || { tail -40 /tmp/emulator.log; exit 1; }
adb shell getprop ro.product.cpu.abilist
timeout 180 adb install -r "$apk"
adb logcat -c
failed=0
# Twice: a crash that depends on what the first start stored shows only on the second.
for start in 1 2; do
  adb shell am start -W -n "$pkg/.MainActivity" || true
  sleep 25
  if adb shell pidof "$pkg" >/dev/null; then echo "start $start: running"; else echo "start $start: CLOSED"; failed=1; fi
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc)="[^"]+"' | sort -u | head -30 || true
  adb shell am force-stop "$pkg"
done
echo "== crash log"; adb logcat -d -b crash -v brief | head -150
echo "== app log"; adb logcat -d -v brief ReactNativeJS:V ReactNative:V AndroidRuntime:E DEBUG:V libc:F ExpoModulesCore:V unknown:W '*:S' | tail -120
exit $failed
