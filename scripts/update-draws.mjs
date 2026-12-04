// 역대 로또 6/45 당첨번호를 받아 src/data/draws.json 에 저장한다.
// 1순위: 동행복권 공식 사이트, 실패 시(해외 IP 차단 등) 공개 미러 사용.
// 사용법: npm run update-draws
import { readFile, writeFile } from 'node:fs/promises'

const OFFICIAL = 'https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchLtEpsd=all'
const MIRROR = 'https://smok95.github.io/lotto/results/all.json'
const OUT = new URL('../src/data/draws.json', import.meta.url)

const ymd = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
const sortNums = (a) => [...a].sort((x, y) => x - y)

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

// 행 형식: [회차, 날짜, n1..n6, 보너스, 1등 당첨자 수, 1등 1인당 당첨금, 1등 자동, 1등 수동, 1등 반자동]
async function fromOfficial() {
  const list = (await getJson(OFFICIAL))?.data?.list
  if (!Array.isArray(list) || !list.length) throw new Error('응답에 회차 목록이 없습니다')
  return list.map((d) => [
    d.ltEpsd, ymd(d.ltRflYmd),
    ...sortNums([d.tm1WnNo, d.tm2WnNo, d.tm3WnNo, d.tm4WnNo, d.tm5WnNo, d.tm6WnNo]),
    d.bnsWnNo,
    d.rnk1WnNope, d.rnk1WnAmt, d.winType1, d.winType2, d.winType3,
  ])
}

async function fromMirror() {
  const list = await getJson(MIRROR)
  if (!Array.isArray(list) || !list.length) throw new Error('미러 응답이 비어 있습니다')
  return list.map((m) => {
    const f = m.divisions?.[0] ?? {}
    const w = m.winners_combination ?? {}
    return [
      m.draw_no, m.date.slice(0, 10), ...sortNums(m.numbers), m.bonus_no,
      f.winners ?? 0, f.prize ?? 0, w.auto ?? 0, w.manual ?? 0, w.semi_auto ?? 0,
    ]
  })
}

let draws
try {
  if (process.env.FORCE_MIRROR) throw new Error('FORCE_MIRROR')
  draws = await fromOfficial()
  console.log('출처: 동행복권 공식')
} catch (e) {
  console.warn(`공식 사이트 실패 (${e.message}) → 미러 사용`)
  draws = await fromMirror()
  console.log('출처: smok95 미러')
}

draws.sort((a, b) => a[0] - b[0])
for (const [i, d] of draws.entries()) {
  if (d[0] !== i + 1) throw new Error(`${i + 1}회차 누락`)
  const nums = d.slice(2, 9)
  if (nums.some((n) => !(n >= 1 && n <= 45)) || new Set(nums).size !== 7) throw new Error(`${d[0]}회차 번호 이상`)
}

// 기존 데이터보다 회차가 줄어들면 저장하지 않는다 (응답 이상 방지)
const prev = JSON.parse(await readFile(OUT, 'utf8').catch(() => '[]'))
if (draws.length < prev.length) throw new Error(`받은 회차(${draws.length})가 기존(${prev.length})보다 적어 중단`)

await writeFile(OUT, '[\n' + draws.map((d) => JSON.stringify(d)).join(',\n') + '\n]\n')
const last = draws.at(-1)
console.log(`저장 완료: 1~${last[0]}회 (최신 ${last[1]}, 새 회차 ${draws.length - prev.length}개)`)
