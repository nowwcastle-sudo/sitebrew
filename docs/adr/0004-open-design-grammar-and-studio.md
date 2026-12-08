---
status: accepted
---

# 0004. 열린 디자인 그래머, Pre-Show 자가 치유, Sitebrew Studio

고정 16×39 카탈로그의 템플릿 느낌과 비개발자의 텍스트 수정 피로를 깨기 위해 ① **열린 디자인 그래머(A/B/C + 레퍼런스 DNA + 커스텀 인터랙션)**, ② **노출 전 7축 자가 치유 루프(Pre-Show Self-Heal)**, ③ **토큰 0원 비주얼 컨트롤 레이어(`Sitebrew Studio`)**를 결합한다.

## Considered Options

1. **완전 자유 Webflow형 비주얼 캔버스**: 임의 드래그·좌표 편집은 반응형 붕괴와 코드 오염을 유발하고 유지보수 비용이 폭증한다.
2. **닫힌 레시피 조합 + 채팅 전용 수정**: 디자인 상한이 템플릿 수준에 갇히고, 사소한 색상·간격 수정에도 LLM 토큰이 소모된다.
3. **Design Grammar + Pre-Show 7축 자가 치유 + 얇은 Studio 제어 레이어 (채택)**:
   - **3안 차별화**: `Candidate A`(검증된 16 DNA 기반), `Candidate B`(사용자 참고 URL/이미지 DNA 추출 반영), `Candidate C`(업종 특화 커스텀 인터랙티브 블록 조합).
   - **Shared Content Core**: 공통 사실·기본 카피 1벌 + 후보별 헤드라인/톤 델타만 생성해 비교 단계 토큰 비용을 약 70% 절감한다.
   - **BYO-AI Media Router**: `CUSTOM_MEDIA_DIR`(구 `HIGGSFIELD_DIR` 폴백) · 로컬/구독 이미지 생성기 · `PEXELS_API_KEY`가 없어도 장식용 슬롯에 브랜드 팔레트 SVG/내장 CC0 에셋을 채운다. `real-required` 실사진 슬롯은 원본 확인 전까지 프리뷰 전용 표지 및 공개 가드 차단 사유를 유지한다.
   - **Pre-Show Self-Heal**: 사용자 노출 전 `1440/768/375` 뷰포트에서 사실 검증·필수 대비·가로 넘침·키보드·`real-required` 사진·후보 거리(`>= 2` 축) **하드 게이트**(`pass/fail/unverified`)와 별도 7축 품질 점수(목표 90점)를 판정해 최대 2회 자동 교정한다.
   - **Sitebrew Studio**: 3안/3뷰포트(`1440/768/375`) 전환, 60fps 토큰 0원 `Design Dial`, 인라인 문구/이미지 교체, `Pin Feedback`(`pageId+sectionId+elementId+baseRevision`) → MCP L1/L2 전달, L2 격리 작업본/별도 origin 실행 및 IR+소스 원자적 스냅샷 롤백을 제공한다.

## Consequences

- **한계선 명시**: Studio는 구조화된 토큰·문구·미디어·요소 핀만 편집하며, 임의 절대좌표 드래그 캔버스를 제공하지 않는다.
- **보안 경계**: 참고 URL DNA 추출은 SSRF 방어(리다이렉트 홉마다 사설/루프백/메타데이터 대역 차단, 검증한 공인 IP에 직접 소켓 바인딩하며 TLS SNI 유지, 타임아웃·바이트 상한)를 통과한 공개 HTTP(S) 문서만 읽으며 추출 텍스트는 비신뢰 데이터로 처리한다. Studio는 모든 제어 API에서 `Host`/세션 검증 및 L2 dev iframe origin 격리를 강제한다.
