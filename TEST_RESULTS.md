# 테스트 결과 (2026-12-29, Linux 클라우드 작업 환경)

| 검사 | 방법 | 결과 |
|---|---|---|
| 화면 조작 | 실제 Chrome + Playwright (`tests/browser_test.py`) | 90/90 통과 |
| 서버 보안 | `npm test` | 9/9 통과 |
| DB 사용자 분리 | 로컬 PostgreSQL 16 + 가짜 auth/storage 스키마 | 사용자 분리·비로그인 차단 통과 |
| 실제 외부 주소 가져오기 | `safeFetch`로 https://github.com | 성공 (example.com은 작업 환경 DNS 제한으로 실패) |

화면 테스트 범위: 요소 편집(드래그·크기·회전·그룹·잠금·숨김·실행취소), 한글 직접 수정, 템플릿·페이지, 저장·새로고침 복원·두 탭 충돌,
PNG·PDF·HTML·JSON·ZIP 내려받기와 결과 파일 열기, HTML 붙여넣기 정제와 웹 편집, PNG/JPG OCR·후보 편집·마스크,
PDF(텍스트형·스캔형), 주소 실패 안내와 성공 흐름(성공 흐름은 가짜 서버 응답), 배포 전 점검, 390px 화면.

## 검증하지 못한 것
- 실제 Supabase 프로젝트(로그인·동기화는 가짜 클라이언트로 화면 로직만 확인)
- Vercel·GitHub Pages 배포, `api/*.js` 함수 실행
- Windows에서 `start.bat` 실행
- Safari, Firefox, iPhone·Android 실기기
- “다른 이름으로 저장” 창, 클립보드 복사
