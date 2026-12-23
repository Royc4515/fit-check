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
 adb install -r "$1"; python3 lab/pics.py; node lab/stub.js >>/tmp/stub.log 2>&1 & sleep 25; adb reverse tcp:54321 tcp:54321; adb logcat -c
alive(){ if adb shell pidof $pkg >/dev/null; then echo "[$1] running"; else echo "[$1] CLOSED"; adb logcat -d -b crash -v brief | tail -60; adb logcat -d -v brief ReactNativeJS:V AndroidRuntime:E '*:S' | tail -40; adb logcat -c; go; fi; }
ui(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2 | awk '!s[$0]++' | head -${1:-25} | paste -sd'|'; }
shot(){ adb exec-out screencap -p > /tmp/s.png; python3 -c "
from PIL import Image;i=Image.open('/tmp/s.png').convert('RGB');i.thumbnail((720,1600));i.save('/tmp/s.jpg',quality=70)" && echo "SHOT $1 $(base64 -w0 /tmp/s.jpg)"; }
go(){ adb shell am start -W -n $pkg/.MainActivity >/dev/null; sleep ${1:-12}; }
open(){ adb shell am start -W -a android.intent.action.VIEW -d "fitcheck://$1" $pkg >/dev/null 2>&1; sleep 7; alive "$1"; ui; shot "$1"; }
go 25; alive sign-in
adb shell am force-stop $pkg
db=/data/data/$pkg/databases/RKStorage; adb shell ls -la /data/data/$pkg/databases
node lab/stub.js session > /tmp/session.json
host=localhost; key="sb-$host-auth-token"
adb pull $db /tmp/RK >/dev/null; python3 - "$key" <<'P'
import sqlite3,sys;c=sqlite3.connect('/tmp/RK');print(c.execute("select key from catalystLocalStorage").fetchall());c.execute("insert or replace into catalystLocalStorage values(?,?)",(sys.argv[1],open('/tmp/session.json').read().strip()));c.commit()
P
own=$(adb shell stat -c %u:%g /data/data/$pkg | tr -d '\r'); adb shell rm -f $db-journal $db-wal $db-shm; adb push /tmp/RK $db >/dev/null; adb shell chown $own $db; adb shell restorecon $db
pics(){ grep -c "GET /r2/$1" /tmp/stub.log; }
count(){ echo "== $1: light $(pics t/) (different $(grep -o 'GET /r2/t/[^ ]*' /tmp/stub.log | sort -u | wc -l)), full $(pics c/)"; adb shell dumpsys meminfo $pkg | grep -E 'TOTAL PSS|Graphics:|Native Heap:' | head -3; }
count(){ echo "== $1: r2 $(grep -a 'GET /r2/t/' /tmp/stub.log | sort -u | wc -l) of $(grep -ac 'GET /r2/t/' /tmp/stub.log), storage $(grep -a 'GET /storage' /tmp/stub.log | sort -u | wc -l) of $(grep -ac 'GET /storage' /tmp/stub.log), full $(grep -ac 'GET /r2/c/' /tmp/stub.log)"; }
: > /tmp/stub.log; go 45; alive online; count "online, 11 files gone from r2 and 6 of them from both"; shot today-first
adb shell am force-stop $pkg; adb shell rm -rf /data/data/$pkg/cache/image_manager_disk_cache; adb reverse --remove-all; : > /tmp/stub.log
go 25; alive offline; ui 12; shot offline; count "no connection"
adb reverse tcp:54321 tcp:54321; sleep 75; alive untouched; count "a connection again, the app untouched"; shot back-untouched
adb shell am force-stop $pkg; adb shell rm -rf /data/data/$pkg/cache/image_manager_disk_cache; adb reverse --remove-all; : > /tmp/stub.log; go 25; shot offline-again
adb shell input keyevent HOME; sleep 3; adb reverse tcp:54321 tcp:54321; go 15; alive back-online; count "back to the screen with a connection"; shot back-online; sleep 30
adb shell input keyevent HOME; sleep 3; : > /tmp/stub.log; go 15; count "to the screen again"
adb shell "ls /data/data/$pkg/cache | grep -c picture-"
for i in 1 2 3 4; do adb shell am force-stop $pkg; adb reverse --remove-all; go 26; echo "== cold offline $i: $(ui 40 | grep -oE 'לובש|טוען|ההצעה לא מתחשבת[^|]*|הפעולה לא נשמרה' | sort -u | paste -sd,)"; shot "cold-$i"; adb reverse tcp:54321 tcp:54321; done
sleep 25; shot cold-back
adb shell am force-stop $pkg; touch /tmp/nopics; : > /tmp/stub.log
go 20; alive second; count "second start, the server has no pictures"; shot today-second
open wardrobe; adb shell input swipe 540 1700 540 500 300; sleep 2; shot wardrobe-scrolled; open outfits; count "after wardrobe and outfits"
sleep 5; echo "== asked for again"; grep "GET /r2" /tmp/stub.log | sort | uniq -c | head -8
adb shell input keyevent HOME; sleep 3; : > /tmp/stub.log; go 10; count "back from the background"
echo "== js"; adb logcat -d -v brief ReactNativeJS:V '*:S' | tail -30
