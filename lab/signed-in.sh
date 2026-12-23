#!/usr/bin/env bash
# Lab only. $1 apk
set -uo pipefail
api=30 pkg=com.royc4515.fitcheck image="system-images;android-30;google_apis;x86_64" bin="$ANDROID_HOME/cmdline-tools/latest/bin"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null
sudo udevadm control --reload-rules && sudo udevadm trigger --name-match=kvm
yes | "$bin/sdkmanager" --install emulator platform-tools "$image" >/dev/null
export ANDROID_AVD_HOME="$HOME/avd"; mkdir -p "$ANDROID_AVD_HOME"
echo no | "$bin/avdmanager" create avd -f -n lab -k "$image" -d pixel_6 >/dev/null
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
emulator -avd lab -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 >/tmp/emulator.log 2>&1 &
timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done' || exit 1
adb root; sleep 4; adb wait-for-device
if [ -n "${LANG_TAG:-}" ]; then adb shell "setprop persist.sys.locale $LANG_TAG; setprop ctl.restart zygote"; sleep 15; timeout 200 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ] || ! pm path android >/dev/null 2>&1; do sleep 2; done'; sleep 20; fi
 adb install -r "$1"; node lab/stub.js >/tmp/stub.log 2>&1 & sleep 25; adb reverse tcp:54321 tcp:54321; adb logcat -c
alive(){ if adb shell pidof $pkg >/dev/null; then echo "[$1] running"; else echo "[$1] CLOSED"; adb logcat -d -b crash -v brief | tail -60; adb logcat -d -v brief ReactNativeJS:V AndroidRuntime:E '*:S' | tail -40; adb logcat -c; go; fi; }
ui(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2 | awk '!s[$0]++' | head -${1:-25} | paste -sd'|'; }
shot(){ adb exec-out screencap -p > /tmp/s.png; python3 -c "
from PIL import Image;i=Image.open('/tmp/s.png').convert('RGB');i.thumbnail((720,1600));i.save('/tmp/s.jpg',quality=70)" && echo "SHOT $1 $(base64 -w0 /tmp/s.jpg)"; }
go(){ adb shell am start -W -n $pkg/.MainActivity >/dev/null; sleep ${1:-12}; }
open(){ adb shell am start -W -a android.intent.action.VIEW -d "fitcheck://$1" $pkg >/dev/null 2>&1; sleep 7; alive "$1"; ui; shot "$1"; }
go 25; alive sign-in; ui; shot sign-in
adb shell input swipe 540 1700 540 500 400; sleep 2; adb shell input swipe 540 1700 540 500 400; sleep 3; alive sign-in-scrolled; shot sign-in-scrolled
adb shell am force-stop $pkg
db=/data/data/$pkg/databases/RKStorage; adb shell ls -la /data/data/$pkg/databases
node lab/stub.js session > /tmp/session.json
host=localhost; key="sb-$host-auth-token"
adb pull $db /tmp/RK >/dev/null; python3 - "$key" <<'P'
import sqlite3,sys;c=sqlite3.connect('/tmp/RK');print(c.execute("select key from catalystLocalStorage").fetchall());c.execute("insert or replace into catalystLocalStorage values(?,?)",(sys.argv[1],open('/tmp/session.json').read().strip()));c.commit()
P
own=$(adb shell stat -c %u:%g /data/data/$pkg | tr -d '\r'); adb shell rm -f $db-journal $db-wal $db-shm; adb push /tmp/RK $db >/dev/null; adb shell chown $own $db; adb shell restorecon $db
go 25; alive today; ui 60; shot today
adb shell input swipe 850 1400 200 1400 250; sleep 3; alive swipe-look; shot swipe-look
for p in wardrobe intake profile outfits insights design-system style archive location invite contact; do open $p; done
id=$(node -p "JSON.parse(require('fs').readFileSync('packages/engine/__fixtures__/wardrobe.json'))[0].id"); open "item/$id"; adb shell input swipe 540 900 540 1800 300; sleep 2; alive item-drag
echo "== js"; adb logcat -d -v brief ReactNativeJS:V '*:S' | tail -40; echo "== stub"; sort /tmp/stub.log | uniq -c | sort -rn | head -20
