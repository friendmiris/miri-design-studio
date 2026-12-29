# MIRI Design Studio

브라우저에서 포스터·카드뉴스·설문지·웹페이지를 요소 단위로 고치는 편집기입니다.
HTML/CSS/JS(빌드 과정 없음)와 작은 Node 서버로 되어 있고, `npm install` 없이 실행됩니다.

> 이 버전은 기존 MIRI Design Studio 소스 없이 **요청서만 보고 새로 만든 것**입니다. 이전 작업물이나 기능은 이어지지 않습니다.

## 1. 실행 (Windows)
1. [Node.js](https://nodejs.org) 20 이상을 설치합니다.
2. ZIP을 풀고 `start.bat`을 두 번 누릅니다.
3. 브라우저에서 http://localhost:4173 이 열립니다. 처음에 “연결할 수 없음”이 보이면 새로고침하세요.

Mac·Linux: `./start.sh` · `index.html`을 직접 더블클릭하면 동작하지 않습니다.

## 2. 사용법
| 왼쪽 메뉴 | 하는 일 |
|---|---|
| 작업물 | 저장된 목록, JSON 백업·복원, 보관함(삭제·덮어쓰기 전 사본), 클라우드 |
| 템플릿 | 새 작업물 만들기 / 지금 작업물에 쪽 추가 |
| 요소 | 글자·도형·이미지 넣기 |
| 레이어 | 순서 확인, 잠금·숨김, 가려진 요소 선택 |
| 페이지 | 추가·복제·삭제·순서 |
| 웹·파일 | 주소·HTML·이미지·PDF 가져오기 |
| 배포 | 공개 전 점검, ZIP, 배포 주소 기록 |

- 선택: 클릭 / Shift+클릭 / 빈 곳 끌기(마우스). 이동 중 Alt: 자석 끄기.
- 글자: 두 번 눌러 바로 수정. Ctrl+Z/Y, Ctrl+D 복제, Ctrl+G 그룹, 방향키 이동.
- 이미지: 속성 패널의 “부분 수정·분리·모자이크”(지우기, 되살리기, 모자이크, 배경 채우기, 상자 분리).
- 웹 편집(원본 보존 모드): 반응형을 유지합니다. 아래의 휴대폰·태블릿·PC 버튼으로 확인합니다.
  자유 배치가 필요하면 “웹·파일 > 요소 분리 모드 복사본”을 만듭니다.

### 내보내기
PNG(3배), 인쇄용 PDF, 편집 가능한 HTML, 방문자용 정적 HTML, 다중 페이지 ZIP, JSON 백업.
편집 가능한 HTML과 JSON에는 **숨긴 레이어(가져온 원본 그림 포함)** 가 들어갑니다. 남에게 주거나 공개하지 마세요.
방문자용 HTML과 ZIP에는 숨긴 요소가 들어가지 않습니다.

## 3. 주소로 가져오기
내가 소유했거나 수정·재사용 권한이 있는 사이트만 사용하세요. 로그인·유료 페이지는 우회하지 않습니다.
- HTTPS 443만, DNS와 리디렉션마다 공인 IP 검사, 확인한 IP로만 연결, 시간·크기 제한, 쿠키 미전송.
- 같은 호스트의 CSS·이미지만 포함합니다. 외부 CDN 파일은 빠집니다.
- JavaScript로 그려지는 화면, 로그인, DB, 서버 동작은 복제되지 않습니다. 이 경우 “브라우저 스냅샷 코드”를 쓰세요.

## 4. 여러 기기 동기화 (선택, Supabase)
1. Supabase에서 **새 프로젝트**를 만듭니다.
2. SQL Editor에서 `supabase/schema.sql`을 실행합니다(테이블, 비공개 버킷, RLS).
3. `.env.example`을 `.env`로 복사해 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`를 채웁니다.
   **service_role / secret 키는 넣지 마세요.** publishable 키만 브라우저에 전달됩니다.
4. 서버를 다시 켜고 “작업물” 아래에서 가입·로그인합니다.

저장할 때마다 새 파일을 올리므로 이전 판이 남습니다. 저장 공간이 늘어나면 대시보드에서 오래된 파일을 정리하세요.
다른 기기가 먼저 저장했다면 덮어쓰지 않고 “동기화 충돌”로 알려 줍니다.
같은 PC를 여러 사람이 쓰면 브라우저 저장소(로컬 작업물)는 공유되므로 브라우저 프로필을 나누세요.

## 5. 배포
### 편집기 자체를 Vercel에
```
npx vercel login
npx vercel        # 반드시 '새 프로젝트'를 선택
npx vercel --prod
```
환경변수(Project Settings > Environment Variables):
- `IMPORT_ACCESS_CODE`(긴 임의 문자열) 또는 `IMPORT_ALLOWED_EMAILS` + Supabase 값.
  둘 다 없으면 배포 서버의 주소 가져오기는 **항상 거부**됩니다.
- 선택: `ALLOWED_DOMAINS=mysite.kr,example.com`

요청 횟수 제한은 함수 인스턴스별이라 완전하지 않습니다. 공개 운영하려면 Vercel Firewall의 제한도 켜세요.
GitHub Pages에는 `public/` 폴더만 올릴 수 있고, 주소 가져오기·주소 확인·클라우드는 동작하지 않습니다.

### 만든 작업물을 공개
“배포” 메뉴에서 점검 → ZIP → 새 폴더에 풀기 → 새 Vercel 프로젝트 또는 새 GitHub 저장소. ZIP 안의 `배포안내.txt` 참고.

## 6. 테스트
```
npm test                          # 서버 보안 9개 (Node만 필요)
node server/index.js              # 다른 창에서 켜 둔 뒤
pip install playwright pillow && npm run test:browser   # 화면 조작 (Chrome 필요, CHROME=경로)
```
`tests/rls_stub.sql` → `supabase/schema.sql` → `tests/rls_test.sql` 순서는 **로컬 PostgreSQL 전용**입니다.

결과와 검증하지 못한 항목은 `TEST_RESULTS.md`에 있습니다.

## 7. 남은 한계
- 그림에는 원본 레이어가 없어 완전한 복구는 불가능합니다. OCR은 틀릴 수 있고 글꼴은 비슷한 것으로 바뀝니다.
- 배경 복원은 단색·완만한 그라데이션에서만 자연스럽습니다. 사진·무늬 위에서는 번집니다.
- AI 세그멘테이션 모델은 넣지 않았습니다(색 차이·윤곽 기반 + 수동 수정).
- PDF 벡터 도형은 배경 그림 한 장에 남습니다. 회전 글자는 분리하지 않습니다. 50쪽까지.
- 인쇄용 PDF는 그림 PDF라 글자 선택·CMYK·도련을 지원하지 않습니다.
- 웹페이지의 PNG/PDF는 다시 그린 근사치입니다. 폼·영상·외부 글꼴은 다를 수 있습니다.
- 요소 분리 모드는 배경 이미지, 가상 요소, 복잡한 장식, 문단 안 일부 서식이 빠질 수 있습니다.
- 그룹 전체 회전, 터치에서의 끌어서 영역 선택은 없습니다(모바일은 레이어에서 선택).
- 웹 편집 모드의 “숨김/잠금/그룹”은 편집기 전용 표시입니다.

## 참고 문서
- https://supabase.com/docs/guides/storage/security/access-control
- https://supabase.com/docs/guides/storage/schema/helper-functions
- https://vercel.com/docs/functions/runtimes/node-js

사용한 라이브러리·글꼴의 라이선스는 `public/vendor/licenses/`에 있습니다.
