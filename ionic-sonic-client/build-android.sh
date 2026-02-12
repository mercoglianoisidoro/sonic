#!/bin/bash

set -e

echo "Building Ionic app..."
ionic build

echo "Syncing with Capacitor..."
npx cap sync

echo "Building Android APK..."
cd android
export ANDROID_HOME=~/Library/Android/sdk
export JAVA_HOME=/opt/homebrew/opt/openjdk@21
./gradlew assembleDebug

echo ""
echo "✅ Build successful!"
echo ""
echo "APK location:"
echo "$(pwd)/app/build/outputs/apk/debug/app-debug.apk"
