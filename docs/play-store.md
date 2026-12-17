# Google Play 출시 준비 (안드로이드)

패키지 이름 `com.contenthibi.dualplanner` (iOS 번들 ID와 같음, Play에 한 번 올리면 못 바꿈). 대상 API 36.
계정: 콘텐츠 히비(Content HIBI) 조직 계정. D-U-N-S는 2026-12-16 Apple 조회 화면으로 무료 신청.

## 순서
1. D-U-N-S 번호 받기 → contenthibi@gmail.com으로 Play Console 조직 계정 가입(25달러, 연락처 인증)
2. 앱 만들기(이름 DUAL Planner, 무료 앱, 앱 내 구입 있음)
3. 업로드 키 만들기 → 레포 Secrets `ANDROID_KEYSTORE_BASE64`·`ANDROID_KEYSTORE_PASSWORD`·`ANDROID_KEY_ALIAS`·`ANDROID_KEY_PASSWORD`
4. `android-release` 워크플로로 AAB 만들기 → **첫 업로드는 Play Console에서 손으로**(내부 테스트 트랙). Play 앱 서명 사용
5. Play Console › 앱 무결성에서 **앱 서명 키 SHA-1**과 업로드 키 SHA-1을 확인 → Google Cloud(프로젝트 992928610624)에 Android OAuth 클라이언트 두 개(패키지 이름 같게) 만들기. 이게 있어야 구글 로그인 창이 뜬다
6. Apple 개발자(콘텐츠 히비 팀) › Services ID `com.contenthibi.dualplanner.web`의 Return URL에 `https://api.contenthibi.com/auth/apple/return` 추가 → 안드로이드 Apple 로그인
7. 수익 창출 › 인앱 상품: 일회성 상품 `sokji1y`(1년치 속지, 26,000원 기준, 지역별 자동 환산)
8. 서비스 계정(Play Console API 접근) JSON → Secret `PLAY_SERVICE_ACCOUNT_JSON`. 이후 업로드는 워크플로가 한다
9. 아래 스토어 등록정보·데이터 보안·콘텐츠 등급 채우기 → 내부 테스트로 기기 시험(로그인·결제) → 프로덕션 심사

## 스토어 등록정보

### 한국어
- **앱 이름(30자)**: DUAL Planner
- **간단한 설명(80자)**: 지금, 가장 필요한 AI플래너. 적으면 날짜를 읽어 마감 전에 알려 줍니다.
- **자세한 설명**: iOS `store-text.json`의 ko.description에서 아래만 바꾼다
  - 「아이폰 캘린더 일정 함께 보기」 → 「휴대폰 캘린더 일정 함께 보기」
  - 「홈 화면과 잠금 화면 위젯」 줄은 뺀다(안드로이드 위젯은 아직 없음)
  - 「펼치면 두 쪽」 문단은 그대로(갤럭시 폴드에서 펼치면 두 쪽)

### English
- **Short description**: The AI planner you need now. Jot it down; it reads the date and reminds you.
- **Full description**: en-US description with the same two changes (phone calendar; no widget line).

### 그래픽
- 앱 아이콘 512×512(icons/icon-512.png), 그래픽 이미지 1024×500(새로 만듦)
- 휴대전화 스크린샷 2~8장(iOS 상점 다섯 장을 안드로이드 화면으로 다시 찍기), 7인치·10인치 태블릿 스크린샷(펼친 폴드 두 쪽 화면 활용)

## 데이터 보안(Data safety) 답 초안
| 항목 | 답 |
|---|---|
| 데이터를 수집하나요 | 예 |
| 제3자와 공유 | 아니요(처리 업체 Cloudflare·Anthropic은 '서비스 제공자'라 공유에 안 들어감). 메타 SDK는 안드로이드에 넣지 않음 |
| 전송 중 암호화 | 예(HTTPS) |
| 삭제 요청 | 예 — 앱 메뉴 › 계정 › 계정 삭제, 웹에서도 같은 기능 |
| 개인 정보 › 이름·이메일·사용자 ID | 수집, 앱 기능·계정 관리, 선택(로그인할 때만) |
| 앱 활동 › 기타 사용자 생성 콘텐츠(할 일·메모) | 수집, 앱 기능, 필수 |
| 앱 활동 › 앱 상호작용 | 수집, 분석(단계별 사용 기록), 필수 |
| 캘린더 › 일정 | 수집(제목·시각), 앱 기능, 선택 |
| 사진 | 수집(하루 사진·종이 찍기), 앱 기능, 선택 |
| 구매 기록 | 수집(결제 결과·오류 코드), 분석, 필수 |
| 기기 ID | 수집(설치마다 만든 무작위 식별값), 앱 기능, 필수 |
| 위치·연락처·광고 ID | 수집 안 함 |

처리방침 1절의 「결제는 Apple이 처리」를 「Apple 또는 Google이 처리」로 고쳐야 한다.

## 그 밖의 설정
- **앱 액세스**: 로그인 없이 다 쓸 수 있음 → "제한 없음"
- **광고**: 앱 안에 광고 없음
- **콘텐츠 등급**: 설문에서 모두 "아니요" → 전체 이용가
- **타겟층**: 만 18세 이상(아동 대상 아님)
- **권한 설명**: 캘린더 읽기·쓰기(기기 캘린더 일정을 오늘 화면에 보여 주고, 약속을 캘린더에 넣을 때), 알림
- **카테고리**: 생산성
