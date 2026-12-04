# 로또 번호 추천

역대 로또 6/45 당첨번호와 겹치지 않는 번호를 추천해 주는 모바일용 React 사이트.

**사이트:** https://nakwon.github.io/lotto/

## 자동 갱신

`.github/workflows/deploy.yml` 이 매주 토요일 22:00(KST), 일요일 09:00(KST)에 실행되어
새 당첨번호를 받아 `src/data/draws.json` 에 커밋하고 사이트를 다시 배포한다.
Actions 탭에서 "Run workflow" 로 수동 실행도 가능.

당첨번호 출처는 동행복권 공식 사이트이며, 접속이 막히면 공개 미러(smok95.github.io/lotto)를 쓴다.
사이트를 열 때도 빌드 이후 추첨된 회차가 있으면 미러에서 받아 보충한다.

## 개발

- `npm run dev` — 개발 서버 (같은 Wi-Fi의 휴대폰에서 `http://<PC IP>:5173`)
- `npm run update-draws` — 당첨번호 수동 갱신
- `npm run build` — `dist/` 정적 파일 생성
