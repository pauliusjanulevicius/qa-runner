#!/usr/bin/env bash
# Runs inside reactivecircus/android-emulator-runner once the emulator has booted.
set -uo pipefail
adb wait-for-device
adb shell wm size 1125x2436      # 375 x 812 CSS px …
adb shell wm density 480         # … at 3x
adb shell settings put global window_animation_scale 0
sleep 3
node crossbrowser/android.mjs
