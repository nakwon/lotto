import raw from './data/draws.json'

export type FirstPrize = { winners: number; prize: number; auto: number; manual: number; semi: number }
export type Draw = { round: number; date: string; nums: number[]; bonus: number; first?: FirstPrize }
export type Strictness = 6 | 5 | 4

type Row = [number, string, ...number[]]
const toDraw = (r: Row): Draw => ({
  round: r[0],
  date: r[1],
  nums: r.slice(2, 8) as number[],
  bonus: r[8] as number,
  first: r.length > 9
    ? { winners: r[9] as number, prize: r[10] as number, auto: r[11] as number, manual: r[12] as number, semi: r[13] as number }
    : undefined,
})

/** 빌드 시점에 저장된 역대 당첨번호 (npm run update-draws 로 갱신) */
export const bundledDraws: Draw[] = (raw as unknown as Row[]).map(toDraw)

// ---------- 최신 회차 자동 보충 (빌드 이후 추첨된 회차) ----------
const EXTRA_KEY = 'lotto.extraDraws.v1'
// CORS 가 열려 있는 공개 미러 (동행복권 공식 API 는 브라우저에서 직접 호출 불가)
const MIRROR = 'https://smok95.github.io/lotto/results'

export function loadExtraDraws(): Draw[] {
  try {
    const list = JSON.parse(localStorage.getItem(EXTRA_KEY) ?? '[]') as Draw[]
    const last = bundledDraws.at(-1)!.round
    return list.filter((d) => d.round > last)
  } catch {
    return []
  }
}

export function drawTime(d: Pick<Draw, 'date'>): Date {
  return new Date(`${d.date}T20:45:00+09:00`)
}

type MirrorDraw = {
  draw_no: number; numbers: number[]; bonus_no: number; date: string
  divisions?: { prize?: number; winners?: number }[]
  winners_combination?: { auto: number; semi_auto: number; manual: number }
}
const fromMirror = (m: MirrorDraw): Draw => ({
  round: m.draw_no,
  date: m.date.slice(0, 10),
  nums: [...m.numbers].sort((a, b) => a - b),
  bonus: m.bonus_no,
  first: m.divisions?.[0]
    ? {
        winners: m.divisions[0].winners ?? 0,
        prize: m.divisions[0].prize ?? 0,
        auto: m.winners_combination?.auto ?? 0,
        manual: m.winners_combination?.manual ?? 0,
        semi: m.winners_combination?.semi_auto ?? 0,
      }
    : undefined,
})

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json() as Promise<T>
}

/** 마지막으로 알고 있는 회차 이후의 당첨번호를 받아온다. 새로 받은 회차만 반환. */
export async function fetchNewDraws(known: Draw[]): Promise<Draw[]> {
  const last = known.at(-1)!
  // 다음 추첨 시각이 아직 안 지났으면 요청하지 않는다
  if (Date.now() < drawTime(last).getTime() + 7 * 86400_000) return []
  const latest = await getJson<MirrorDraw>(`${MIRROR}/latest.json`)
  const out: Draw[] = []
  for (let n = last.round + 1; n <= latest.draw_no; n++) {
    out.push(n === latest.draw_no ? fromMirror(latest) : fromMirror(await getJson<MirrorDraw>(`${MIRROR}/${n}.json`)))
  }
  if (out.length) {
    const merged = [...loadExtraDraws(), ...out]
    localStorage.setItem(EXTRA_KEY, JSON.stringify(merged))
  }
  return out
}

/** 원 단위 금액을 "17억 5,910만원" 형태로 */
export function formatWon(won: number): string {
  const eok = Math.floor(won / 1e8)
  const man = Math.floor((won % 1e8) / 1e4)
  if (eok && man) return `${eok.toLocaleString()}억 ${man.toLocaleString()}만원`
  if (eok) return `${eok.toLocaleString()}억원`
  return `${man.toLocaleString()}만원`
}

// ---------- 중복 검사 인덱스 ----------
const keyOf = (nums: number[]) => [...nums].sort((a, b) => a - b).join('-')

function toMask(nums: number[]): [number, number] {
  let lo = 0
  let hi = 0
  for (const n of nums) {
    if (n <= 31) lo |= 1 << (n - 1)
    else hi |= 1 << (n - 32)
  }
  return [lo >>> 0, hi >>> 0]
}

function popcount(x: number): number {
  x -= (x >>> 1) & 0x55555555
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

export type DrawIndex = { draws: Draw[]; exact: Map<string, Draw>; lo: Uint32Array; hi: Uint32Array }

export function buildIndex(draws: Draw[]): DrawIndex {
  const lo = new Uint32Array(draws.length)
  const hi = new Uint32Array(draws.length)
  const exact = new Map<string, Draw>()
  draws.forEach((d, i) => {
    ;[lo[i], hi[i]] = toMask(d.nums)
    exact.set(keyOf(d.nums), d)
  })
  return { draws, exact, lo, hi }
}

/** 역대 당첨번호 중 가장 많이 겹치는 회차 */
export function bestOverlap(nums: number[], idx: DrawIndex): { count: number; draw?: Draw } {
  const [l, h] = toMask(nums)
  let best = 0
  let at = -1
  for (let i = 0; i < idx.lo.length; i++) {
    const c = popcount(l & idx.lo[i]) + popcount(h & idx.hi[i])
    if (c > best) {
      best = c
      at = i
      if (c === 6) break
    }
  }
  return { count: best, draw: at >= 0 ? idx.draws[at] : undefined }
}

export function findExact(nums: number[], idx: DrawIndex): Draw | undefined {
  return idx.exact.get(keyOf(nums))
}

// ---------- 번호 생성 ----------
function randInt(max: number): number {
  // [0, max) 균등 난수 (crypto 기반, modulo bias 제거)
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / max) * max
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return buf[0] % max
}

function sample(pool: number[], k: number): number[] {
  const a = [...pool]
  for (let i = 0; i < k; i++) {
    const j = i + randInt(a.length - i)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, k)
}

export type GenerateOptions = {
  count: number
  include: number[]
  exclude: number[]
  /** 역대 당첨번호와 이 개수 이상 겹치면 버린다 (6 = 완전히 같은 조합만 제외) */
  strictness: Strictness
}

export type Combo = { nums: number[]; overlap: number; overlapDraw?: Draw }

export function generate(opts: GenerateOptions, idx: DrawIndex): Combo[] {
  const { count, include, exclude, strictness } = opts
  const banned = new Set([...include, ...exclude])
  const pool = Array.from({ length: 45 }, (_, i) => i + 1).filter((n) => !banned.has(n))
  const need = 6 - include.length
  if (need < 0) throw new Error('고정수는 최대 5개까지 선택할 수 있어요.')
  if (pool.length < need) throw new Error('제외수가 너무 많아 6개를 채울 수 없어요.')

  const picks: Combo[] = []
  const seen = new Set<string>()
  let attempts = 0
  while (picks.length < count) {
    if (++attempts > 300_000) {
      throw new Error('조건을 만족하는 조합을 찾지 못했어요. 고정수/제외수를 줄이거나 중복 기준을 완화해 보세요.')
    }
    const nums = [...include, ...sample(pool, need)].sort((a, b) => a - b)
    const key = keyOf(nums)
    if (seen.has(key) || idx.exact.has(key)) continue
    const { count: overlap, draw } = bestOverlap(nums, idx)
    if (overlap >= strictness) continue
    seen.add(key)
    picks.push({ nums, overlap, overlapDraw: draw })
  }
  return picks
}

// ---------- 당첨 확인 ----------
export function rankOf(nums: number[], d: Draw): number {
  const hit = nums.filter((n) => d.nums.includes(n)).length
  if (hit === 6) return 1
  if (hit === 5) return nums.includes(d.bonus) ? 2 : 3
  if (hit === 4) return 4
  if (hit === 3) return 5
  return 0
}

/** 저장 시각 이후 처음 추첨된 회차 */
export function targetDraw(savedAt: string, draws: Draw[]): Draw | undefined {
  const t = new Date(savedAt).getTime()
  // 판매 마감(토 20:00) 이후 저장한 번호는 다음 회차 대상
  return draws.find((d) => drawTime(d).getTime() - 45 * 60_000 > t)
}

export function nextRoundInfo(draws: Draw[]): { round: number; date: Date } {
  const last = draws.at(-1)!
  let round = last.round + 1
  let date = new Date(drawTime(last).getTime() + 7 * 86400_000)
  while (date.getTime() < Date.now()) {
    round++
    date = new Date(date.getTime() + 7 * 86400_000)
  }
  return { round, date }
}
