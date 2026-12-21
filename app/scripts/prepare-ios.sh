#!/usr/bin/env bash
# DUAL Planner iOS 프로젝트 준비 (macOS 러너). www/ 가 채워진 뒤 호출한다.
set -euo pipefail
cd "$(dirname "$0")/.."
test -f www/index.html

# 번들 ID: 워크플로의 APP_ID(출시용 com.contenthibi.dualplanner / 예전 com.hvsodream.dualplanner).
# 저장소의 기본값은 예전 ID라, 다르면 Capacitor 설정과 앱 그룹(엔타이틀먼트·SharedStore)을 여기서 바꿔 쓴다. 안드로이드 패키지는 건드리지 않는다.
OLD_ID=com.hvsodream.dualplanner
APP_ID="${APP_ID:-$OLD_ID}"
if [ "$APP_ID" != "$OLD_ID" ]; then
  sed -i '' "s/\"appId\": \"$OLD_ID\"/\"appId\": \"$APP_ID\"/" capacitor.config.json
  grep -rl "group\.$OLD_ID" native/ios | while read -r f; do sed -i '' "s/group\.$OLD_ID/group.$APP_ID/g" "$f"; done
  grep -q "\"$APP_ID\"" capacitor.config.json || { echo '번들 ID 교체 실패'; exit 1; }
  ! grep -rq "group\.$OLD_ID" native/ios || { echo '앱 그룹 교체 실패'; exit 1; }
fi
echo "[prepare-ios] APP_ID=$APP_ID"

# Capacitor 8.5+ 템플릿(UIScene) — iOS 27 SDK 빌드·아이폰 듀오 전체 화면 조건
if [ ! -d ios ]; then npx cap add ios --packagemanager CocoaPods; fi
npx cap sync ios

# 최소 iOS 17.0(위젯 체크·앱 인텐트)
sed -i '' -E 's/IPHONEOS_DEPLOYMENT_TARGET = [0-9.]+;/IPHONEOS_DEPLOYMENT_TARGET = 17.0;/g' ios/App/App.xcodeproj/project.pbxproj
sed -i '' -E "s/^platform :ios, '[0-9.]+'/platform :ios, '17.0'/" ios/App/Podfile
# 메타(페이스북) SDK — 광고로 들어온 설치를 세는 데만 쓴다(FB_APP_ID가 있을 때만: 출시용 빌드).
# 광고 식별자(IDFA)는 모으지 않는다 → 추적 허용 창(ATT)을 띄우지 않는다. 로그인·공유 모듈은 넣지 않는다(CoreKit 하나).
if [ -n "${FB_APP_ID:-}" ]; then
  grep -q "FBSDKCoreKit" ios/App/Podfile || python3 - <<'PY'
import re
p = 'ios/App/Podfile'
s = open(p).read()
m = re.search(r"^target 'App' do\n", s, re.M)
assert m, "Podfile에 target 'App' 없음"
s = s[:m.end()] + "  pod 'FBSDKCoreKit', '~> 18.0'\n" + s[m.end():]
open(p, 'w').write(s)
PY
  grep -q "FBSDKCoreKit" ios/App/Podfile || { echo 'Podfile에 FBSDKCoreKit 추가 실패'; exit 1; }
  # 앱이 켜질 때 SDK를 깨우고, 보내도 되는 때인지는 DualAds가 정한다(방침 시행일·끄기 스위치)
  python3 - <<'PY'
import re
p = 'ios/App/App/AppDelegate.swift'
s = open(p).read()
if 'FBSDKCoreKit' not in s:
    s = s.replace('import UIKit\n', 'import UIKit\nimport FBSDKCoreKit\n', 1)
    m = re.search(r"func application\(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: \[UIApplication\.LaunchOptionsKey: Any\]\?\) -> Bool \{\n", s)
    assert m, 'AppDelegate에 didFinishLaunchingWithOptions 없음'
    s = s[:m.end()] + "        ApplicationDelegate.shared.application(application, didFinishLaunchingWithOptions: launchOptions)\n        DualAds.apply()\n" + s[m.end():]
    open(p, 'w').write(s)
PY
  grep -q "ApplicationDelegate.shared.application" ios/App/App/AppDelegate.swift || { echo 'AppDelegate에 메타 SDK 시작 코드 추가 실패'; exit 1; }
fi
(cd ios/App && pod install)

# 앱 전용 Swift 파일 + 위젯·공유 확장 타깃
ruby scripts/add-native.rb
# 시작 화면을 DualViewController 로(앱 전용 플러그인 등록)
sed -i '' -E 's/customClass="CAPBridgeViewController" customModule="Capacitor"/customClass="DualViewController" customModule="App" customModuleProvider="target"/' ios/App/App/Base.lproj/Main.storyboard
grep -q 'DualViewController' ios/App/App/Base.lproj/Main.storyboard || { echo 'Main.storyboard 교체 실패'; exit 1; }
# 앱 전용 플러그인을 Capacitor 기본 플러그인 목록에도 올린다(웹에 기능 목록이 실리도록)
python3 - <<'PY'
import json
p = 'ios/App/App/capacitor.config.json'
c = json.load(open(p))
l = c.get('packageClassList') or []
if 'DualNativePlugin' not in l: l.append('DualNativePlugin')
c['packageClassList'] = l
json.dump(c, open(p, 'w'), indent=2)
print('[prepare-ios] packageClassList:', l)
PY
grep -q DualNativePlugin ios/App/App/capacitor.config.json || { echo 'packageClassList 등록 실패'; exit 1; }

PLIST=ios/App/App/Info.plist
PB="/usr/libexec/PlistBuddy -c"
set_plist() { $PB "Delete :$1" "$PLIST" 2>/dev/null || true; $PB "Add :$1 $2 $3" "$PLIST"; }
set_plist CFBundleDisplayName string "DUAL"
set_plist ITSAppUsesNonExemptEncryption bool false
# 상점의 「언어」 표시와 iOS 설정의 앱별 언어 칸: 한국어·영어·중국어 간체·번체(1.0.3에서 켬)·일본어(1.0.8)·스페인어·독일어·프랑스어(1.0.9)
set_plist CFBundleDevelopmentRegion string ko
$PB "Delete :CFBundleLocalizations" "$PLIST" 2>/dev/null || true
$PB "Add :CFBundleLocalizations array" "$PLIST"
$PB "Add :CFBundleLocalizations:0 string ko" "$PLIST"
$PB "Add :CFBundleLocalizations:1 string en" "$PLIST"
$PB "Add :CFBundleLocalizations:2 string zh-Hans" "$PLIST"
$PB "Add :CFBundleLocalizations:3 string zh-Hant" "$PLIST"
$PB "Add :CFBundleLocalizations:4 string ja" "$PLIST"
$PB "Add :CFBundleLocalizations:5 string es" "$PLIST"
$PB "Add :CFBundleLocalizations:6 string de" "$PLIST"
$PB "Add :CFBundleLocalizations:7 string fr" "$PLIST"
sed -i '' -E 's/developmentRegion = en;/developmentRegion = ko;/' ios/App/App.xcodeproj/project.pbxproj
set_plist UIRequiresFullScreen bool false
set_plist UIStatusBarStyle string UIStatusBarStyleDarkContent
set_plist UIViewControllerBasedStatusBarAppearance bool true
set_plist NSCalendarsFullAccessUsageDescription string "오늘 일정을 플래너 맨 위 일정 칸에 보여 줘요 · Shows your events for today at the top of the planner"
set_plist NSCalendarsUsageDescription string "오늘 일정을 플래너 맨 위 일정 칸에 보여 줘요 · Shows your events for today at the top of the planner"
set_plist NSCameraUsageDescription string "오늘 사진 한 장을 찍어 그날 기록에 붙여요 · Takes one photo to attach to the record of the day"
set_plist NSPhotoLibraryUsageDescription string "앨범에서 고른 사진을 그날 기록에 붙여요 · Attaches a photo you pick to the record of the day"
# 위젯의 「적기」가 앱을 여는 주소(dualplanner://write)
$PB "Delete :CFBundleURLTypes" "$PLIST" 2>/dev/null || true
$PB "Add :CFBundleURLTypes array" "$PLIST"
$PB "Add :CFBundleURLTypes:0 dict" "$PLIST"
$PB "Add :CFBundleURLTypes:0:CFBundleURLName string $APP_ID" "$PLIST"
$PB "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$PLIST"
$PB "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string dualplanner" "$PLIST"

# 메타 SDK 설정(출시용 빌드만). 클라이언트 토큰은 앱에 실어 보내는 공개 값이다(앱 시크릿이 아니다).
if [ -n "${FB_APP_ID:-}" ]; then
  test -n "${FB_CLIENT_TOKEN:-}" || { echo 'FB_CLIENT_TOKEN 없음'; exit 1; }
  $PB "Add :CFBundleURLTypes:0:CFBundleURLSchemes:1 string fb$FB_APP_ID" "$PLIST"
  set_plist FacebookAppID string "$FB_APP_ID"
  set_plist FacebookClientToken string "$FB_CLIENT_TOKEN"
  set_plist FacebookDisplayName string "DUAL Planner"
  # 기본은 끔 — DualAds.apply()가 방침 시행일과 끄기 스위치를 보고 켠다
  set_plist FacebookAutoLogAppEventsEnabled bool false
  # 광고 식별자는 모으지 않는다(추적 허용 창 없음)
  set_plist FacebookAdvertiserIDCollectionEnabled bool false
  # 애플의 광고 성과 집계(SKAdNetwork)에 메타를 등록 — 개인을 가리키지 않는 설치 수 집계
  $PB "Delete :SKAdNetworkItems" "$PLIST" 2>/dev/null || true
  $PB "Add :SKAdNetworkItems array" "$PLIST"
  $PB "Add :SKAdNetworkItems:0 dict" "$PLIST"
  $PB "Add :SKAdNetworkItems:0:SKAdNetworkIdentifier string v9wttpbfk9.skadnetwork" "$PLIST"
  $PB "Add :SKAdNetworkItems:1 dict" "$PLIST"
  $PB "Add :SKAdNetworkItems:1:SKAdNetworkIdentifier string n38lu8286q.skadnetwork" "$PLIST"
  echo "[prepare-ios] Meta SDK 설정: 앱 $FB_APP_ID"
fi

# 앱 아이콘: 레포의 1024 아이콘(테라코타 천 + 접힌 D)
ICON_DIR=ios/App/App/Assets.xcassets/AppIcon.appiconset
for f in "$ICON_DIR"/*.png; do sips -s format png -z 1024 1024 www/icons/icon-1024.png --out "$f" >/dev/null; done
# 알파 채널 없애기(App Store 아이콘 규칙)
for f in "$ICON_DIR"/*.png; do sips -s format jpeg "$f" --out /tmp/i.jpg >/dev/null && sips -s format png /tmp/i.jpg --out "$f" >/dev/null; done

# 실행 화면: 테라코타 단색(곧바로 앱 표지가 이어진다)
SPLASH_DIR=ios/App/App/Assets.xcassets/Splash.imageset
if [ -d "$SPLASH_DIR" ]; then
  python3 - "$SPLASH_DIR" <<'PY'
import sys, os, struct, zlib
d = sys.argv[1]
def png(path, w, h, rgb):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    def chunk(t, data): c = struct.pack('>I', len(data)) + t + data; return c + struct.pack('>I', zlib.crc32(t + data) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
for f in os.listdir(d):
    if f.endswith('.png'): png(os.path.join(d, f), 2732, 2732, (0xA9, 0x50, 0x3A))
PY
fi
plutil -lint "$PLIST"
grep -q "UIApplicationSceneManifest" "$PLIST" || { echo "Info.plist에 UIApplicationSceneManifest 없음"; exit 1; }
echo "[prepare-ios] done"
