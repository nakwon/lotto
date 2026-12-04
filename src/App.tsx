import { useEffect, useMemo, useState } from 'react'
import {
  bestOverlap, buildIndex, bundledDraws, fetchNewDraws, findExact, formatWon, generate, loadExtraDraws,
  nextRoundInfo, rankOf, targetDraw, type Combo, type Draw, type Strictness,
} from './lotto'
import { copyText, useStored } from './storage'

type Tab = 'pick' | 'history' | 'saved'
type Saved = { id: string; nums: number[]; savedAt: string }

export default function App() {
  const [tab, setTab] = useState<Tab>('pick')
  const [draws, setDraws] = useState<Draw[]>(() => [...bundledDraws, ...loadExtraDraws()])
  const [syncMsg, setSyncMsg] = useState<string>()
  const idx = useMemo(() => buildIndex(draws), [draws])
  const [saved, setSaved] = useStored<Saved[]>('lotto.saved.v1', [])
  const [toast, setToast] = useState<string>()

  useEffect(() => {
    let alive = true
    fetchNewDraws(draws)
      .then((fresh) => {
        if (!alive || !fresh.length) return
        setDraws((prev) => [...prev, ...fresh.filter((f) => f.round > prev.at(-1)!.round)])
        setSyncMsg(`${fresh.at(-1)!.round}회까지 새로 받았어요`)
      })
      .catch(() => alive && setSyncMsg('최신 회차를 받아오지 못했어요 (오프라인?)'))
    return () => {
      alive = false
    }
    // 첫 로드 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(undefined), 1800)
    return () => clearTimeout(t)
  }, [toast])

  const save = (nums: number[]) => {
    const key = nums.join(',')
    if (saved.some((s) => s.nums.join(',') === key)) return setToast('이미 저장된 번호예요')
    const item = { id: crypto.randomUUID(), nums, savedAt: new Date().toISOString() }
    setSaved((prev) => (prev.some((s) => s.nums.join(',') === key) ? prev : [item, ...prev]))
    setToast('저장했어요')
  }

  const last = draws.at(-1)!
  const next = nextRoundInfo(draws)

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>로또 번호 추천</h1>
          <p className="sub">
            역대 {last.round.toLocaleString()}회 당첨번호와 겹치지 않는 조합 · 다음 {next.round}회
          </p>
        </div>
      </header>

      <main>
        {tab === 'pick' && <PickTab idx={idx} onSave={save} savedKeys={new Set(saved.map((s) => s.nums.join(',')))} notify={setToast} />}
        {tab === 'history' && <HistoryTab draws={draws} syncMsg={syncMsg} />}
        {tab === 'saved' && (
          <SavedTab saved={saved} draws={draws} idx={idx} onRemove={(id) => setSaved(saved.filter((s) => s.id !== id))} notify={setToast} />
        )}
      </main>

      {toast && <div className="toast" role="status">{toast}</div>}

      <nav className="tabs">
        <TabButton active={tab === 'pick'} onClick={() => setTab('pick')} icon="🎲" label="번호 추천" />
        <TabButton active={tab === 'history'} onClick={() => setTab('history')} icon="📜" label="역대 당첨" />
        <TabButton active={tab === 'saved'} onClick={() => setTab('saved')} icon="⭐" label={`내 번호${saved.length ? ` ${saved.length}` : ''}`} />
      </nav>
    </div>
  )
}

function TabButton(p: { active: boolean; onClick: () => void; icon: string; label: string }) {
  return (
    <button className={`tab ${p.active ? 'on' : ''}`} onClick={p.onClick}>
      <span className="tab-icon" aria-hidden>{p.icon}</span>
      <span>{p.label}</span>
    </button>
  )
}

export function Ball({ n, size = 'md', dim, bonus }: { n: number; size?: 'sm' | 'md' | 'lg'; dim?: boolean; bonus?: boolean }) {
  const band = n <= 10 ? 1 : n <= 20 ? 2 : n <= 30 ? 3 : n <= 40 ? 4 : 5
  return <span className={`ball b${band} ${size} ${dim ? 'dim' : ''} ${bonus ? 'bonus' : ''}`}>{n}</span>
}

// ======================= 번호 추천 =======================
const MAX_COUNT = 20

const STRICT_OPTS: { v: Strictness; label: string; desc: string }[] = [
  { v: 6, label: '1등 조합 제외', desc: '역대 1등 번호 6개와 완전히 같은 조합만 제외' },
  { v: 5, label: '5개 이상 제외', desc: '역대 당첨번호와 5개 이상 겹치는 조합도 제외 (2·3등 패턴 회피)' },
  { v: 4, label: '4개 이상 제외', desc: '역대 당첨번호와 4개 이상 겹치는 조합까지 제외 (가장 엄격)' },
]

function PickTab({ idx, onSave, savedKeys, notify }: {
  idx: ReturnType<typeof buildIndex>; onSave: (n: number[]) => void; savedKeys: Set<string>; notify: (m: string) => void
}) {
  const [count, setCount] = useStored('lotto.count.v2', 10)
  const [strictness, setStrictness] = useStored<Strictness>('lotto.strict', 5)
  const [include, setInclude] = useStored<number[]>('lotto.include', [])
  const [exclude, setExclude] = useStored<number[]>('lotto.exclude', [])
  const [picks, setPicks] = useState<Combo[]>([])
  const [error, setError] = useState<string>()
  const [showFilter, setShowFilter] = useState(include.length + exclude.length > 0)
  const [rollKey, setRollKey] = useState(0)

  const cycle = (n: number) => {
    if (include.includes(n)) {
      setInclude(include.filter((x) => x !== n))
      setExclude([...exclude, n].sort((a, b) => a - b))
    } else if (exclude.includes(n)) {
      setExclude(exclude.filter((x) => x !== n))
    } else {
      if (include.length >= 5) return notify('고정수는 최대 5개예요')
      setInclude([...include, n].sort((a, b) => a - b))
    }
  }

  const roll = () => {
    try {
      setPicks(generate({ count, include, exclude, strictness }, idx))
      setError(undefined)
      setRollKey((k) => k + 1)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const copyAll = async () => {
    const text = picks.map((p, i) => `${String.fromCharCode(65 + i)}  ${p.nums.map((n) => String(n).padStart(2, '0')).join(' ')}`).join('\n')
    notify((await copyText(text)) ? '복사했어요' : '복사에 실패했어요')
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="row between">
          <span className="label">추천 개수</span>
          <div className="stepper">
            <button onClick={() => setCount(Math.max(1, count - 1))} aria-label="추천 개수 줄이기">−</button>
            <b>{count}</b>
            <button onClick={() => setCount(Math.min(MAX_COUNT, count + 1))} aria-label="추천 개수 늘리기">+</button>
          </div>
        </div>
        <div className="chips">
          {[1, 5, 10, 20].map((n) => (
            <button key={n} className={count === n ? 'on' : ''} onClick={() => setCount(n)}>{n}개</button>
          ))}
        </div>

        <div className="label mt">역대 당첨번호 중복 기준</div>
        <div className="seg">
          {STRICT_OPTS.map((o) => (
            <button key={o.v} className={strictness === o.v ? 'on' : ''} onClick={() => setStrictness(o.v)}>
              {o.label}
            </button>
          ))}
        </div>
        <p className="hint">{STRICT_OPTS.find((o) => o.v === strictness)!.desc}</p>

        <button className="link mt" onClick={() => setShowFilter(!showFilter)}>
          {showFilter ? '▾' : '▸'} 고정수 / 제외수
          {(include.length > 0 || exclude.length > 0) && (
            <span className="pill">
              고정 {include.length} · 제외 {exclude.length}
            </span>
          )}
        </button>
        {showFilter && (
          <div className="filter">
            <p className="hint">한 번 누르면 <b className="t-in">고정</b>, 두 번 누르면 <b className="t-ex">제외</b>, 세 번 누르면 해제</p>
            <div className="grid45">
              {Array.from({ length: 45 }, (_, i) => i + 1).map((n) => {
                const st = include.includes(n) ? 'in' : exclude.includes(n) ? 'ex' : ''
                return (
                  <button key={n} className={`cell ${st}`} onClick={() => cycle(n)} aria-label={`${n}번 ${st === 'in' ? '고정' : st === 'ex' ? '제외' : ''}`}>
                    {n}
                  </button>
                )
              })}
            </div>
            {(include.length > 0 || exclude.length > 0) && (
              <button className="link small" onClick={() => { setInclude([]); setExclude([]) }}>
                모두 해제
              </button>
            )}
          </div>
        )}
      </section>

      <button className="primary" onClick={roll}>
        {picks.length ? '다시 뽑기' : '번호 뽑기'}
      </button>

      {error && <div className="error">{error}</div>}

      {picks.length > 0 && (
        <section className="card" key={rollKey}>
          <div className="row between">
            <span className="label">추천 번호</span>
            <button className="link small" onClick={copyAll}>전체 복사</button>
          </div>
          <ul className="picks">
            {picks.map((p, i) => (
              <li key={p.nums.join()} className="pick" style={{ animationDelay: `${i * 60}ms` }}>
                <span className="game">{String.fromCharCode(65 + i)}</span>
                <div className="pick-body">
                  <div className="balls">
                    {p.nums.map((n) => <Ball key={n} n={n} />)}
                  </div>
                  <div className="meta">
                    역대 최대 {p.overlap}개 일치
                    {p.overlapDraw && p.overlap >= 3 && <> · {p.overlapDraw.round}회</>}
                  </div>
                </div>
                <button className={`icon-btn ${savedKeys.has(p.nums.join(',')) ? 'saved' : ''}`} onClick={() => onSave(p.nums)} aria-label="저장">
                  {savedKeys.has(p.nums.join(',')) ? '★' : '☆'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Checker idx={idx} />
    </div>
  )
}

/** 직접 고른 번호가 역대 당첨번호와 겹치는지 확인 */
function Checker({ idx }: { idx: ReturnType<typeof buildIndex> }) {
  const [text, setText] = useState('')
  const nums = useMemo(
    () => [...new Set((text.match(/\d+/g) ?? []).map(Number).filter((n) => n >= 1 && n <= 45))].sort((a, b) => a - b),
    [text],
  )
  const ready = nums.length === 6
  const exact = ready ? findExact(nums, idx) : undefined
  const best = ready ? bestOverlap(nums, idx) : undefined
  return (
    <section className="card">
      <div className="label">내 번호 중복 확인</div>
      <input
        className="input"
        inputMode="numeric"
        placeholder="예: 3 11 17 24 38 42"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {nums.length > 0 && (
        <div className="balls mt">
          {nums.map((n) => <Ball key={n} n={n} size="sm" />)}
        </div>
      )}
      {ready && (
        <p className={`result ${exact ? 'bad' : 'good'}`}>
          {exact
            ? `${exact.round}회(${exact.date}) 1등 번호와 똑같아요!`
            : `역대 1등 조합과 겹치지 않아요 · 최대 ${best!.count}개 일치${best!.draw && best!.count >= 3 ? ` (${best!.draw.round}회)` : ''}`}
        </p>
      )}
      {nums.length > 6 && <p className="hint">숫자를 6개만 입력해 주세요</p>}
    </section>
  )
}

// ======================= 역대 당첨 =======================
type HistorySort = 'recent' | 'prize' | 'winners'
const SORTS: { v: HistorySort; label: string }[] = [
  { v: 'recent', label: '최신순' },
  { v: 'prize', label: '1등 당첨금순' },
  { v: 'winners', label: '1등 인원순' },
]

function HistoryTab({ draws, syncMsg }: { draws: Draw[]; syncMsg?: string }) {
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(30)
  const [sort, setSort] = useState<HistorySort>('recent')
  const filtered = useMemo(() => {
    const ns = (q.match(/\d+/g) ?? []).map(Number)
    let list = [...draws].reverse()
    // 숫자 하나이고 46 이상이거나 '회'로 끝나면 회차 검색, 그 외엔 번호 포함 검색
    if (ns.length === 1 && (ns[0] > 45 || q.trim().endsWith('회'))) list = list.filter((d) => d.round === ns[0])
    else if (ns.length) list = list.filter((d) => ns.every((n) => d.nums.includes(n)))
    if (sort === 'prize') list.sort((a, b) => (b.first?.prize ?? 0) - (a.first?.prize ?? 0))
    if (sort === 'winners') list.sort((a, b) => (b.first?.winners ?? 0) - (a.first?.winners ?? 0))
    return list
  }, [q, draws, sort])

  const stats = useMemo(() => {
    const withFirst = draws.filter((d) => d.first)
    const total = withFirst.reduce((s, d) => s + d.first!.winners, 0)
    const none = withFirst.filter((d) => d.first!.winners === 0).length
    const top = withFirst.reduce<Draw | undefined>((m, d) => (!m || d.first!.prize > m.first!.prize ? d : m), undefined)
    return { total, none, top }
  }, [draws])

  const freq = useMemo(() => {
    const f = new Array(46).fill(0)
    for (const d of draws) for (const n of d.nums) f[n]++
    return f
  }, [draws])
  const hot = useMemo(() => Array.from({ length: 45 }, (_, i) => i + 1).sort((a, b) => freq[b] - freq[a]).slice(0, 6), [freq])

  return (
    <div className="stack">
      <section className="card">
        <div className="label">가장 많이 나온 번호</div>
        <div className="balls mt">
          {hot.map((n) => (
            <span key={n} className="hot">
              <Ball n={n} size="sm" />
              <small>{freq[n]}회</small>
            </span>
          ))}
        </div>
        {syncMsg && <p className="hint">{syncMsg}</p>}
      </section>

      <section className="card">
        <div className="label">역대 1등 요약</div>
        <dl className="stats">
          <div><dt>누적 1등</dt><dd>{stats.total.toLocaleString()}명</dd></div>
          <div><dt>1등 없던 회차</dt><dd>{stats.none}회</dd></div>
          {stats.top && (
            <div className="wide">
              <dt>역대 최고 1인 당첨금</dt>
              <dd>{formatWon(stats.top.first!.prize)} <small>({stats.top.round}회 · {stats.top.first!.winners}명)</small></dd>
            </div>
          )}
        </dl>
      </section>

      <input
        className="input"
        inputMode="search"
        placeholder="회차(예: 1000회) 또는 번호(예: 7 27)"
        value={q}
        onChange={(e) => { setQ(e.target.value); setLimit(30) }}
      />
      <div className="seg">
        {SORTS.map((o) => (
          <button key={o.v} className={sort === o.v ? 'on' : ''} onClick={() => { setSort(o.v); setLimit(30) }}>
            {o.label}
          </button>
        ))}
      </div>
      <p className="hint">{filtered.length.toLocaleString()}개 회차</p>

      <ul className="draws">
        {filtered.slice(0, limit).map((d) => (
          <li key={d.round} className="draw">
            <div className="draw-head">
              <b>{d.round}회</b>
              <span>{d.date}</span>
            </div>
            <div className="balls">
              {d.nums.map((n) => <Ball key={n} n={n} size="sm" />)}
              <span className="plus">+</span>
              <Ball n={d.bonus} size="sm" bonus />
            </div>
            {d.first && <FirstPrizeRow f={d.first} />}
          </li>
        ))}
      </ul>
      {filtered.length > limit && (
        <button className="secondary" onClick={() => setLimit(limit + 50)}>더 보기</button>
      )}
    </div>
  )
}

function FirstPrizeRow({ f }: { f: NonNullable<Draw['first']> }) {
  if (f.winners === 0) return <div className="first none">1등 당첨자 없음 (이월)</div>
  const kinds = [
    ['자동', f.auto],
    ['수동', f.manual],
    ['반자동', f.semi],
  ].filter(([, n]) => (n as number) > 0)
  return (
    <div className="first">
      <div className="row between">
        <span><b>1등 {f.winners}명</b> · 1인당 {formatWon(f.prize)}</span>
      </div>
      {kinds.length > 0 && <div className="kinds">{kinds.map(([k, n]) => `${k} ${n}`).join(' · ')}</div>}
    </div>
  )
}

// ======================= 내 번호 =======================
function SavedTab({ saved, draws, idx, onRemove, notify }: {
  saved: Saved[]; draws: Draw[]; idx: ReturnType<typeof buildIndex>; onRemove: (id: string) => void; notify: (m: string) => void
}) {
  if (!saved.length) {
    return (
      <div className="empty">
        <p>저장한 번호가 없어요.</p>
        <p className="hint">추천 번호 옆 ☆ 를 누르면 여기에 저장되고, 추첨 후 당첨 여부를 알려줘요.</p>
      </div>
    )
  }
  const copyAll = async () => {
    const text = saved.map((s) => s.nums.map((n) => String(n).padStart(2, '0')).join(' ')).join('\n')
    notify((await copyText(text)) ? '복사했어요' : '복사에 실패했어요')
  }
  return (
    <div className="stack">
      <div className="row between">
        <span className="hint">저장한 뒤 처음 추첨된 회차로 당첨을 확인해요</span>
        <button className="link small" onClick={copyAll}>전체 복사</button>
      </div>
      <ul className="draws">
        {saved.map((s) => {
          const target = targetDraw(s.savedAt, draws)
          const rank = target ? rankOf(s.nums, target) : -1
          const exact = findExact(s.nums, idx)
          return (
            <li key={s.id} className="draw">
              <div className="draw-head">
                <span>{new Date(s.savedAt).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' })} 저장</span>
                {target ? (
                  <span className={`badge ${rank > 0 ? 'win' : ''}`}>
                    {target.round}회 {rank > 0 ? `${rank}등 🎉` : '낙첨'}
                  </span>
                ) : (
                  <span className="badge wait">추첨 대기</span>
                )}
              </div>
              <div className="row between">
                <div className="balls">
                  {s.nums.map((n) => (
                    <Ball key={n} n={n} size="sm" dim={!!target && !target.nums.includes(n) && target.bonus !== n} />
                  ))}
                </div>
                <button className="icon-btn" onClick={() => onRemove(s.id)} aria-label="삭제">✕</button>
              </div>
              {exact && exact.round !== target?.round && <p className="hint">⚠ {exact.round}회 1등 번호와 같은 조합이에요</p>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
