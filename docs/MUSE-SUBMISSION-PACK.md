# Muse 제출용 정보 — Pi Next Hackathon App #2 (`TripMesh Pi`)

- **대회명:** Pi Next Hackathon (Pi Network · 마감 `2027-01-06 16:59 KST` / `2027-01-05 23:59 PST`, 총상금 `200,000 USDT`, 1인 3앱 중 **#2**)
- **프로젝트명:** TripMesh Pi
- **태그라인 (1줄, 영어):** Exact dynamic-programming travel itinerary optimizer with off-chain sly_data SHA-256 privacy commitments and Consent Card over-cap blocking on Pi Network.
- **카테고리/트랙:** Open Theme — Privacy-Preserving Commerce & Travel Concierge (Pi SDK v2 Web App)
- **공개 repo URL:** https://github.com/dividendforensics/tripmesh-pi (MIT 라이선스)
- **라이브 데모 링크:** https://dividendforensics.github.io/tripmesh-pi/ (`HTTP 200`, Playwright Live QA **`CONSOLE_ERRORS=0`, `PAGE_ERRORS=0`**)
- **데모 영상 YouTube URL:** *(업로드 필요 — 영어 Neural TTS 나레이션 + 실시간 조작 1080p MP4 준비 완료: `D:\Hackathons\10_PiNext_App2_TripMeshPi\deliverables\tripmesh-pi-demo-narrated.mp4`, **`44.67초`**, `3.74 MB`, `1920x1080 30fps`, `mean -19.9 dB / max -1.5 dB`)*
- **스크린샷 파일 경로 (로컬 & 공개 GitHub raw URL):**
  1. `D:\Hackathons\10_PiNext_App2_TripMeshPi\deliverables\screenshots\01-plan-optimizer.png` — https://raw.githubusercontent.com/dividendforensics/tripmesh-pi/main/docs/screenshots/01-plan-optimizer.png
  2. `D:\Hackathons\10_PiNext_App2_TripMeshPi\deliverables\screenshots\02-consent-checkout-overcap.png` — https://raw.githubusercontent.com/dividendforensics/tripmesh-pi/main/docs/screenshots/02-consent-checkout-overcap.png
  3. `D:\Hackathons\10_PiNext_App2_TripMeshPi\deliverables\screenshots\03-privacy-commitment-tamper.png` — https://raw.githubusercontent.com/dividendforensics/tripmesh-pi/main/docs/screenshots/03-privacy-commitment-tamper.png
  4. `D:\Hackathons\10_PiNext_App2_TripMeshPi\deliverables\screenshots\04-z3-formal-spec.png` — https://raw.githubusercontent.com/dividendforensics/tripmesh-pi/main/docs/screenshots/04-z3-formal-spec.png
- **Built With 태그:** `pi-network`, `pi-sdk`, `typescript`, `react`, `vite`, `nodejs`, `z3-smt`, `fast-check`, `vitest`, `web-crypto`, `privacy`
- **설명문 (Inspiration / What it does / How we built it / Challenges / Accomplishments / What's next):**
  - **Inspiration:** Travelers want personalized AI itineraries paid in Pi without leaking their dietary allergies, mobility notes, or maximum willingness-to-pay to merchants.
  - **What it does:** Exact branch-and-bound integer micro-Pi itinerary optimizer maximizing joy score under hard Pi budget and time limits, keeping raw private preferences (`sly_data`) off-device while attaching only a **Web Crypto SHA-256 commitment** to each **Consent Card** and enforcing hard **Over-Cap Charge Blocking** before Pi checkout.
  - **How we built it:** React 19 + TypeScript strict mode + Vite (`77.45 kB` gzip), Pi SDK v2 adapter (`Pi.init`, `Pi.authenticate`, `onIncompletePaymentFound`, `Pi.createPayment`), Node Pi API v2 bridge (`server/index.ts`), bespoke editorial pine-terracotta artwork, **Z3 SMT (`4/4 UNSAT PROVED`)**, and **200-run `fast-check` fuzzing**.
  - **Challenges:** Ensuring exact dual-constraint optimality (micro-Pi budget AND time minutes) with zero floating-point drift while verifying raw `sly_data` bytes never enter public Consent Card JSON.
  - **Accomplishments:** Zero-error live deployment (`CONSOLE_ERRORS=0`, `PAGE_ERRORS=0`), **4/4 Z3 proofs**, **3/3 Vitest suites PASS**, and a **44.7s narrated 1080p live demo video**.
  - **What's next:** Live merchant catalog integration with real Pi Developer Console `PI_API_KEY` and multi-day regional itinerary routing.
- **심사자 테스트 지침:**
  1. Open https://dividendforensics.github.io/tripmesh-pi/ → click **`Sign in with Pi`**.
  2. **`Plan & Optimize`**: adjust Pi budget / time sliders and verify instant exact optimization.
  3. **`Consent Checkout`**: pay the trip via Pi → click **`Simulate Over-Cap Attack (+15 π)`** to verify instant `CAP_EXCEEDED` blocking.
  4. **`Privacy Proof`**: verify SHA-256 commitment → click **`Tamper Private Note`** to trigger immediate mismatch detection.
  5. **`Z3 & Pi Spec`**: review the 4 proved safety theorems (`python verification/verify_tripmesh_z3.py`).
- **기존 자산 재활용 부분 / 대회 기간 신규 부분:**
  - **기존 개념 계승 (개념만):** `sly_data` / Consent Card 프라이버시 개념만 기존 *TripMesh*에서 계승.
  - **대회 기간 신규 (100%):** Pi SDK v2 코드베이스, DP 여행 최적화 엔진, Node API v2 브리지, UI, 아트워크, Z3 증명, `fast-check` 퍼징, 나레이션 데모 영상 전부 신규 제작.
- **미완성·목업인 부분 (정직하게):**
  - 데스크톱/GitHub Pages 미리보기는 **`SIMULATED TESTNET PREVIEW`** 배지를 명시적으로 표시합니다. Pi Developer Web Console에서 `PI_API_KEY`를 `.env`에 넣고 Pi Browser에서 실행하면 실결제로 자동 전환됩니다.

## YouTube 업로드용 제목·설명 (꺾쇠 0개 검증)

### Title
`TripMesh Pi — Private Travel Optimizer and Consent Checkout on Pi Network (Pi Next)`

### Description
```text
TripMesh Pi is an exact dynamic-programming travel itinerary optimizer with off-chain sly_data SHA-256 commitments and Consent Card over-cap blocking on Pi Network — App 2 of our Pi Next Hackathon portfolio.

Live interactive demo:
https://dividendforensics.github.io/tripmesh-pi/

Open-source code (MIT):
https://github.com/dividendforensics/tripmesh-pi

Chapters:
0:00 TripMesh Pi overview
0:09 Exact budget and time itinerary optimization
0:21 Consent Checkout and Over-Cap Attack blocking
0:32 SHA-256 privacy commitment proof and Z3 SMT guarantees
```
