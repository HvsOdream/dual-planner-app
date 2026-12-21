# ChatGPT 플러그인 목록 등록 꾸러미

포털(platform.openai.com/plugins) → Upload new or existing plugin에 올릴 ZIP의 원본입니다.
ZIP 만들기: `cd tools/openai-plugin && zip -r ../../dual-planner-openai.zip plugin.json mcp.json assets skills` (포털 CSP 때문에 2026-12-21엔 브라우저에서 같은 구성으로 만들어 올림)

- 심사자 계정: 동의 화면 맨 아래 "연결 주소로 연결"에 시험 플래너 키를 넣는다(Claude 제출 때와 같은 키, knowledge/claude/connector-submission-2026-12-03.md 8번).
- 도메인 확인: 포털이 준 토큰을 worker/wrangler.toml [vars] `OPENAI_APPS_CHALLENGE`에 넣고 배포하면
  `https://api.contenthibi.com/.well-known/openai-apps-challenge`가 그 토큰을 돌려준다.
- `demo_recording_url`은 시연 영상 주소를 넣어야 한다(TODO).
