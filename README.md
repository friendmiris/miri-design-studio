# MIRI Design Studio — 독립 배포판

GitHub + Vercel에서 운영하는 HTML/CSS/JavaScript 디자인 편집기입니다.

- 루트 주소 또는 /studio.html에서 열 수 있습니다.
- 이미지/PDF 분리: 한글/영문 OCR, 반복 카드 구조, 투명 윤곽, 직접 사각형 지정
- HTML 원본 편집 및 정적/기능 보존 내보내기, 웹사이트 수정 이력
- URL 가져오기: Vercel Function에서 허용된 공개 HTTPS 사이트를 제한적으로 읽습니다. 로그인·DB·서버는 복제하지 않습니다. 동적 사이트나 접근이 제한된 사이트는 HTML 파일 가져오기를 사용하세요.
- 저장: 브라우저 IndexedDB의 작업물과 최근 15개 웹 작업물 이력. 기존 Vercel 브라우저의 작업물은 같은 도메인에서 유지됩니다. ChatGPT 사이트의 기존 작업물은 도메인이 달라 JSON 백업으로 옮겨야 합니다. 브라우저 삭제에 대비하여 JSON 백업을 다운로드하세요.
- Vercel은 main 브랜치 변경 시 자동 배포합니다. 원래 저장소 버전은 Git 이력에 남습니다.
- 로컬 정적 편집기 테스트: `python -m http.server 8080 --directory public` (URL 가져오기 서버 제외)
