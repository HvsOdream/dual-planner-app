#!/usr/bin/env bash
# DUAL Planner 안드로이드 프로젝트 준비 (리눅스 러너). www/ 가 채워진 뒤 호출한다.
# iOS와 같은 방식: android/ 폴더는 저장소에 두지 않고 여기서 만든다.
set -euo pipefail
cd "$(dirname "$0")/.."
test -f www/index.html

# 패키지 이름: 출시용은 iOS 번들 ID와 같은 com.contenthibi.dualplanner(Play에 한 번 올리면 못 바꾼다).
# capacitor.config.json의 appId(예전 com.hvsodream.dualplanner)는 iOS 스크립트가 쓰므로 여기서만 바꾼다
OLD_ID=com.hvsodream.dualplanner
APP_ID="${ANDROID_APP_ID:-com.contenthibi.dualplanner}"
sed -i "s/\"appId\": \"$OLD_ID\"/\"appId\": \"$APP_ID\"/" capacitor.config.json
grep -q "\"$APP_ID\"" capacitor.config.json || { echo 'appId 교체 실패'; exit 1; }
echo "[prepare-android] APP_ID=$APP_ID"

if [ ! -d android ]; then npx cap add android; fi
npx cap sync android

# 앱 전용 플러그인(DualNative)과 그것을 올리는 MainActivity
PKG=android/app/src/main/java/$(echo "$APP_ID" | tr . /)
mkdir -p "$PKG"
for f in MainActivity.java DualNativePlugin.java; do sed "s/^package $OLD_ID;/package $APP_ID;/" "native/android/$f" > "$PKG/$f"; done
grep -q "^package $APP_ID;" "$PKG/DualNativePlugin.java"

# 앱 버전(VERSION 파일)과 빌드 번호(ANDROID_VERSION_CODE, 올릴 때마다 커져야 함), 출시 서명(키가 있을 때만), 플러그인이 쓰는 라이브러리
VER=$(cat ../VERSION 2>/dev/null || echo 0.1.0)
CODE="${ANDROID_VERSION_CODE:-1}"
python3 - "$VER" "$CODE" <<'PY'
import re, sys
ver, code = sys.argv[1], sys.argv[2]
p = 'android/app/build.gradle'; s = open(p, encoding='utf-8').read()
s = re.sub(r'versionCode \d+', 'versionCode ' + code, s)
s = re.sub(r'versionName "[^"]*"', 'versionName "%s"' % ver, s)
if 'signingConfigs' not in s:
    s = s.replace('    buildTypes {', """    signingConfigs {
        release {
            if (System.getenv('ANDROID_KEYSTORE')) {
                storeFile file(System.getenv('ANDROID_KEYSTORE'))
                storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ANDROID_KEY_ALIAS')
                keyPassword System.getenv('ANDROID_KEY_PASSWORD')
            }
        }
    }
    buildTypes {""", 1)
    s = s.replace("            minifyEnabled false\n", "            minifyEnabled false\n            if (System.getenv('ANDROID_KEYSTORE')) signingConfig signingConfigs.release\n", 1)
deps = ['com.android.billingclient:billing:8.0.0', 'androidx.credentials:credentials:1.5.0', 'androidx.credentials:credentials-play-services-auth:1.5.0',
        'com.google.android.libraries.identity.googleid:googleid:1.1.1', 'androidx.browser:browser:1.8.0']
add = ''.join('    implementation "%s"\n' % d for d in deps if d.split(':')[1] + ':' not in s)
s = s.replace('dependencies {\n', 'dependencies {\n' + add, 1)
open(p, 'w', encoding='utf-8').write(s)
assert 'billing:8' in s and 'versionCode ' + code in s
print('[prepare-android] build.gradle: 버전', ver, '(', code, ') · 라이브러리 · 서명 설정')
PY

python3 - <<'PY'
import re
p = 'android/app/src/main/AndroidManifest.xml'; s = open(p, encoding='utf-8').read()
# 권한: 캘린더 읽기·쓰기, 알림
for perm in ['android.permission.READ_CALENDAR', 'android.permission.WRITE_CALENDAR', 'android.permission.POST_NOTIFICATIONS']:
    if perm not in s: s = s.replace('</manifest>', '    <uses-permission android:name="%s" />\n</manifest>' % perm)
# 「적기」로 여는 주소(dualplanner://write)
if 'android:scheme="dualplanner"' not in s:
    f = ('            <intent-filter>\n                <action android:name="android.intent.action.VIEW" />\n'
         '                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />\n'
         '                <data android:scheme="dualplanner" />\n            </intent-filter>\n        </activity>')
    assert '</activity>' in s; s = s.replace('        </activity>', f, 1) if '        </activity>' in s else s.replace('</activity>', f, 1)
open(p, 'w', encoding='utf-8').write(s)
# 앱 이름
p = 'android/app/src/main/res/values/strings.xml'; s = open(p, encoding='utf-8').read()
s = re.sub(r'(<string name="(?:app_name|title_activity_main)">)[^<]*', r'\1DUAL', s)
open(p, 'w', encoding='utf-8').write(s)
print('[prepare-android] manifest·strings 고침')
PY
grep -q 'READ_CALENDAR' android/app/src/main/AndroidManifest.xml
grep -q 'android:scheme="dualplanner"' android/app/src/main/AndroidManifest.xml

# 앱 아이콘: 레포의 1024 아이콘(테라코타 천 + 접힌 D). 적응형 아이콘은 가운데만 보이므로 78%로 줄여 얹는다
python3 - <<'PY'
import glob, os, re
from PIL import Image
src = Image.open('www/icons/icon-1024.png').convert('RGBA'); BG = (0xA9, 0x50, 0x3A, 255)
res = 'android/app/src/main/res'
for name, legacy, fg in [('mdpi', 48, 108), ('hdpi', 72, 162), ('xhdpi', 96, 216), ('xxhdpi', 144, 324), ('xxxhdpi', 192, 432)]:
    d = '%s/mipmap-%s' % (res, name); os.makedirs(d, exist_ok=True)
    im = src.resize((legacy, legacy), Image.LANCZOS)
    im.save(d + '/ic_launcher.png'); im.save(d + '/ic_launcher_round.png')
    c = Image.new('RGBA', (fg, fg), BG); k = round(fg * .78); c.paste(src.resize((k, k), Image.LANCZOS), ((fg - k) // 2, (fg - k) // 2))
    c.save(d + '/ic_launcher_foreground.png')
# 적응형 아이콘 바탕색
hit = False
for p in glob.glob(res + '/values/*.xml'):
    s = open(p, encoding='utf-8').read()
    if 'ic_launcher_background' in s:
        s2 = re.sub(r'(<color name="ic_launcher_background">)[^<]*', r'\1#A9503A', s)
        if s2 != s: open(p, 'w', encoding='utf-8').write(s2); hit = True
print('[prepare-android] 아이콘 넣음 · 바탕색', '고침' if hit else '그대로(색 항목 없음)')
PY
echo "[prepare-android] done"
