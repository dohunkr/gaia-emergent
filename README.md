# Gaia Emergent — 3D 지구 자율 AI 문명 시뮬레이션

실제 지구와 동일한 대륙·해양(`world-atlas/countries-110m.json` + `topojson-client`) 위에서, Google Gemini 무료 티어 API로 구동되는 자율 AI 에이전트들이 **구석기(도시 0개)** 상태에서 시작해 스스로 대화·협업·창작·연애·결혼·출산(**딸/자식 = 실제 경량 JS N-gram/Bigram AI 모델 `MiniBrain` 생성**)을 거쳐 **현대·AI 마천루 문명**까지 진화하는 관찰자 전용(Observer-Only) 풀스택 웹 앱입니다.

단일 Cloudflare Workers 프로젝트(`wrangler.jsonc`)로 프런트엔드(Workers Static Assets)와 백엔드(Durable Objects SQLite + WebSocket Hibernation + DO Alarm + Cron Watchdog)를 함께 배포할 수 있습니다.

## 주요 특징

- **정확한 3D 지구 & 공유 육지 판정(`shared/geo.ts`)**: `world-atlas` 대륙 폴리곤 기반으로 바이옴 컬러/범프/구름층/Fresnel 대기 산란 셰이더/밤낮 태양광을 렌더링하며, 백엔드·프런트엔드가 `isLand(lat, lon)`를 공유해 에이전트와 도시가 절대 바다에 스폰되지 않습니다.
- **Era 0 → Era 5 3D 시각화**:
  - Era 0 구석기: 도시 0개, 모닥불, 원시인 아바타, 동굴 핀, 말풍선
  - Era 1 신석기: 흙집 오두막, 농경지 타일
  - Era 2 청동기·철기: 석조 성벽, 신전
  - Era 3 고대·중세: 성채 클러스터, 대륙 간 교역 호(arc)
  - Era 4 산업혁명: 공장, 굴뚝, 철도/항로 아크
  - Era 5 현대·AI: 네온 마천루, 데이터센터 돔, 위성 궤도 링, AI 데이터 네트워크 빔
- **Gemini 무료 티어 자동 순환기(`worker/gemini-rotator.ts`)**:
  - 기본 체인: `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemma-4-31b-it` → `gemma-4-26b-a4b-it`
  - `429` 지수 백오프(60s→180s→600s), `PerDay`/`RPD` 시그니처 감지 시 다음 **태평양 시간 자정**까지 대기, `404` 미지원 모델 24시간 스킵, 전원 소진 시 **로컬 비상 브레인(`LocalFallbackBrain`)** 자동 전환.
- **실제 동작하는 자식 경량 AI 모델(`worker/mini-brain.ts`)**: 결혼한 커플이 부모의 성격·대화·창작 코퍼스를 상속받아 N-gram/Bigram 전이 그래프를 SQLite에 영속 저장하고, 매 틱 학습하며 하위 티어에서 상위 티어로 성장합니다.
- **Workers 무료 한도 보호**: `new_sqlite_classes: ["WorldEngine"]`, 스냅샷 + 신규 행 배치 저장, 주기적 오래된 로그 압축, WebSocket Hibernation, 5분 간격 Cron Watchdog.

## 로컬 실행

1. 패키지 설치:
   ```bash
   npm install
   ```

2. `.dev.vars` 작성 (`.dev.vars.example` 복사):
   ```bash
   cp .dev.vars.example .dev.vars
   ```
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL_CHAIN=gemini-4-hydrogen,gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemma-4-31b-it,gemma-4-26b-a4b-it
   TICK_INTERVAL_MS=20000
   ```
   > **참고**: `GEMINI_API_KEY`가 없어도 시뮬레이션은 로컬 비상 브레인으로 멈추지 않고 자동 실행됩니다. API 키는 절대 `VITE_*` 환경변수나 프런트엔드 코드에 넣지 마세요.

3. 검증 명령:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

4. 로컬 Cloudflare Workers 서버 실행:
   ```bash
   npx wrangler dev --local --port 8787
   ```
   브라우저에서 `http://localhost:8787` 접속.

## Cloudflare Workers 배포

1. Secret 등록:
   ```bash
   npx wrangler secret put GEMINI_API_KEY
   ```

2. 빌드 및 배포:
   ```bash
   npm run build
   npx wrangler deploy
   ```

## REST API (관찰자 읽기 전용)

- `GET /api/world/snapshot` — 전체 월드 상태
- `GET /api/chronicle` — 연대기 다큐멘터리 요약 목록
- `GET /api/creations?type=all|poem|song|invention|board|wedding|model|law` — 창작물/청첩장 아카이브
- `GET /api/agents/:id` — 특정 에이전트 상세 기억·관계·가계도·MiniBrain 스펙
- `GET /api/models/status` — Gemini 모델 로테이션 상태 및 SQLite 쓰기 절약 지표
- `GET /ws` — 실시간 관찰자 WebSocket
