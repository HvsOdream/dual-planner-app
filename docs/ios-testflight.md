# DUAL Planner iOS 앱 (TestFlight)

서일 오피스(hwp-pad)와 같은 틀이다. 맥 없이 GitHub Actions macOS 러너가 빌드·서명·업로드한다.
인증서 레포(`HvsOdream/ios-certs`)·`MATCH_PASSWORD`·App Store Connect API 키는 서일 오피스와 공유한다.

## 구성
- `app/` Capacitor 껍데기. 웹은 레포 루트(index.html·brand·icons·legal·manifest)를 `www/`로 복사해 쓴다.
- `app/native/native.js` 앱 안에서만: 상태 표시줄, 앱이 앞으로 오면 서버에서 다시 받기.
- `app/scripts/prepare-ios.sh` `cap add ios` 뒤 Info.plist, 앱 아이콘(icons/icon-1024.png), 네이비 실행 화면.
- `app/fastlane/Fastfile` match → build → TestFlight.
- `.github/workflows/ios-testflight.yml` 수동 실행.

App ID `com.hvsodream.dualplanner` (Sign in with Apple·인앱결제 켜짐) · 웹 로그인 Services ID는 2026-12-13부터 콘텐츠 히비 팀의 `com.contenthibi.dualplanner.web`(주 App ID `com.contenthibi.dualplanner`, 도메인 `app.contenthibi.com`, 돌아올 주소 `https://app.contenthibi.com/`). Apple은 팀마다 다른 사용자 식별값을 주므로, 웹 Services ID가 앱과 다른 팀이면 같은 Apple ID도 웹에서 다른 계정이 된다.

## 계정 두 개 (2026-12-01)
워크플로 실행 때 `account`를 고른다. 기본은 `hibi`.
- `hibi` 출시용: 콘텐츠 히비 계정(팀 `H6F45B975N`), 번들 ID `com.contenthibi.dualplanner`(+`.widget`·`.share`, 앱 그룹 `group.com.contenthibi.dualplanner`), 인증서 칸 `dual-planner-hibi`. 키 ID·발급자 ID·팀 ID는 워크플로에 적혀 있고, Secrets에는 `ASC_KEY_P8_HIBI`(.p8 내용 그대로) 하나만 넣는다.
- `beta` 예전 테스트용(DUAL Planner Beta): 아래 Secrets 6개 그대로.
저장소 안의 기본 번들 ID는 예전 것이고, `app/scripts/prepare-ios.sh`가 `APP_ID`에 맞춰 Capacitor 설정과 앱 그룹을 바꿔 쓴다.

## 1회 준비
1. App Store Connect에 앱 레코드: 이름·번들 ID `com.hvsodream.dualplanner`·SKU `dual-planner`.
2. 이 레포 Secrets 6개(서일 오피스와 같은 값): `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8_BASE64`, `APPLE_TEAM_ID`, `MATCH_PASSWORD`, `MATCH_GIT_BASIC_AUTHORIZATION`
   → https://github.com/HvsOdream/dual-planner-app/settings/secrets/actions
   값은 Dropbox `00_Data/Cowork/secrets/apple/` 에 있다.

## 빌드
Actions → iOS TestFlight → Run workflow. 첫 빌드 15~25분 → App Store Connect TestFlight 탭에서 처리 10~30분 → 내부 테스터(본인)에게 바로 배포.

## 다음 빌드에서 넣을 것
- 앱 안 로그인: 애플은 기기 로그인 창(aud = 번들 ID라 서버가 두 aud를 받게), 구글은 iOS용 클라이언트 ID + 기기 로그인
- 아침·저녁·일요일 알림(로컬 알림)
- 속지 인앱결제
