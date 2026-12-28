# inso-maker

2000년대 인터넷 소설 대사 짤을 만드는 웹앱. 사진과 대사를 합친 뒤 실제 JPEG 재압축과 리샘플링을 되풀이해 "여러 번 퍼 나른 저화질 짤"로 굽는다.

React + TypeScript + Vite로 만든 정적 사이트다. 서버·DB·로그인·API 키가 없고, 내 사진과 글은 브라우저 밖으로 나가지 않는다. 외부로 나가는 요청은 **이미지 주소로 사진 넣기**뿐이다. 그 주소에서 직접 받고, 사이트가 막아 두었으면 주소만 공개 중계 서비스 [wsrv.nl](https://wsrv.nl)에 보내 받아온다.

## 실행

Node.js 22 이상이 필요하다.

```bash
npm install
npm run dev       # 개발 서버
npm run build     # dist/ 에 빌드
npm run preview   # 빌드 결과 확인
npm test          # 빌드한 뒤 실행. 설치된 크롬으로 주요 기능 확인
```

- 일부만 시험: `node tests/e2e.mjs 풍화 저장`
- 배포된 주소 시험: `E2E_URL=https://주소/ npm test`

## 저장과 백업

- 작업은 브라우저의 IndexedDB에 자동 저장된다. 브라우저 데이터를 지우면 함께 사라진다.
- **저장 → 작업 파일로 백업**은 `.inso` 파일 하나를 내려받는다. 원본 사진, 대사와 서식, 풍화 설정, 그 작업에 쓴 추가 글꼴이 들어 있다.
- 다른 브라우저에서 **불러오기 → 작업 파일 가져오기**로 열거나 창에 끌어다 놓으면 이어서 편집할 수 있다. 기존 작업은 덮어쓰지 않고 새 작업으로 추가된다.
- 내려받는 JPG·PNG에는 EXIF가 없다. 백업 파일은 원본 사진을 그대로 담으므로 촬영 위치 같은 EXIF도 남는다. 남에게 줄 때 주의한다.

## 배포

`dist/`만 올리면 되고, 상대 경로로 빌드해서 하위 경로에서도 동작한다.

- Vercel: `npx vercel --prod`
- GitHub Pages: 저장소 Settings → Pages → Source를 **GitHub Actions**로 바꾸면 `main`에 푸시할 때마다 `.github/workflows/pages.yml`이 `https://계정.github.io/inso-maker/`로 배포한다.

## 구조

| 위치 | 내용 |
| --- | --- |
| `src/render/layout.ts` | 편집기와 같은 CSS로 배치한 뒤 글자 좌표를 읽어 캔버스에 그린다 |
| `src/render/engine.ts` | 사진 보정과 사이버 풍화. 워커에서 실행 |
| `src/render/pipeline.ts` | 미리보기와 내려받기가 함께 쓰는 렌더링 경로 |
| `src/panels/Crop.tsx` | 사진 자르기 창. 원본은 두고 자를 위치만 저장한다 |
| `src/remote.ts` | 이미지 주소로 사진 받기 |
| `src/weather.ts` | 풍화 수치, 스타일, 통합 강도 계산 |
| `src/text/` | ProseMirror 기반 대사 편집기 |

## 글꼴

포함한 글꼴의 출처와 조건은 [licenses/](licenses/README.md)에 있다. 굴림·돋움 계열은 파일을 넣지 않고 기기에 설치된 것을 쓰며, 없는 기기에서는 백묵 굴림·돋움으로 대신한다. 이 경우 줄바꿈이 달라질 수 있다.
