// Based on maclve's B站直播预言（竞猜）网页版 1.0.1 (MIT), Greasy Fork #605089.
export type Side = 1 | 2

export interface Card {
  id: string
  question: string
  a: string
  b: string
  countA: number
  countB: number
  cost: number
  status: number
  mine: number
  correct: number
  deadline: number
}
export interface HistoryItem {
  id: string
  question: string
  answer: string
  mine: string
  anchor: string
  delta: number | null
  status: number
  time: number
}
export interface PredictionState {
  roomId: string
  uid: string
  cards: Card[]
  coins: number | null
  loaded: boolean
  error: string
  histories: HistoryItem[] | null
  historyError: string
  pending: {
    id: string
    side: Side
    question: string
    answer: string
    cost: number
    reward: number
  } | null
  busy: boolean
  blocked: boolean
  notice: string
}
interface Session {
  roomId: () => string
  uid: () => string
  csrf: () => string
  fetch?: typeof fetch
  now?: () => number
  change?: (state: PredictionState) => void
}

const elden = '/xlive/app-ucenter/v1/elden/'
const login = '请先登录哔哩哔哩，再刷新直播间。'
const invalid = '直播接口返回了无法识别的数据。'
const message = (error: unknown) => (error instanceof Error ? error.message : '网络错误')
// Even a disposed room can have a write in flight; don't submit the same round on remount.
const writes = new Set<string>()
const id = (value: unknown) => {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return String(value)
  }
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : ''
}
const number = (value: unknown, fallback = -1): number => {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^-?\d+$/.test(value))) {
    return fallback
  }
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : fallback
}
const string = (value: unknown) => (typeof value === 'string' ? value : '')
const rows = (data: any, key: string) => {
  if (data && (data[key] === null || Array.isArray(data[key]))) {
    return (data[key] ?? []) as any[]
  }
  throw new Error(invalid)
}
const readCard = (item: any): Card => {
  const p = item?.prophet
  if (!p?.question || !id(p.prophet_id)) {
    throw new Error(invalid)
  }
  return {
    id: id(p.prophet_id),
    question: string(p.question.question),
    a: string(p.question.answer_a),
    b: string(p.question.answer_b),
    countA: number(p.answer_count?.a, 0),
    countB: number(p.answer_count?.b, 0),
    cost: number(p.smh_spend),
    status: number(p.prophet_status),
    mine: number(item.my_answer),
    correct: number(p.correct_answer, 0),
    deadline: number(p.count_down_time, 0),
  }
}
export const reward = (card: Card, side: Side, joining: boolean) => {
  const mine = side === 1 ? card.countA : card.countB
  const other = side === 1 ? card.countB : card.countA
  return Math.floor((Math.max(0, card.cost) * other) / Math.max(1, mine + Number(joining)))
}

export const createPredictionModel = (session: Session) => {
  const roomId = id(session.roomId())
  const uid = id(session.uid())
  const now = session.now ?? Date.now
  const request = session.fetch ?? globalThis.fetch.bind(globalThis)
  const reads = new AbortController()
  let anchor = ''
  let offset = 0
  let uncertain = ''
  let sequence = 0
  let reading: Promise<void> | undefined
  let readingHistory: Promise<void> | undefined
  let state: PredictionState = {
    roomId,
    uid,
    cards: [],
    coins: null,
    loaded: false,
    error: uid ? '' : login,
    histories: null,
    historyError: '',
    pending: null,
    busy: false,
    blocked: false,
    notice: '',
  }
  const current = () =>
    !reads.signal.aborted && roomId === id(session.roomId()) && uid === id(session.uid())
  const set = (values: Partial<PredictionState>) => {
    if (current()) {
      state = { ...state, ...values }
      session.change?.(state)
    }
  }
  const key = (round: string) => [uid, anchor, round].join(':')
  const remaining = (card: Card) =>
    Math.max(0, Math.floor((card.deadline * 1000 - now() - offset) / 1000))
  const eligible = (card: Card) =>
    current() &&
    !!uid &&
    !!anchor &&
    uid !== anchor &&
    !state.blocked &&
    !state.error &&
    !writes.has(key(card.id)) &&
    card.status === 1 &&
    card.mine === 0 &&
    card.cost >= 0 &&
    !!card.question &&
    !!card.a &&
    !!card.b &&
    remaining(card) > 0
  const canJoin = (card: Card) => !state.busy && !state.pending && eligible(card)

  const api = async (path: string, params: Record<string, string>, write = false) => {
    const url = new URL(path, 'https://api.live.bilibili.com')
    const fields = new URLSearchParams(params)
    if (!write) {
      url.search = fields.toString()
    }
    const controller = new AbortController()
    const stopRead = () => controller.abort()
    if (!write) {
      reads.signal.addEventListener('abort', stopRead, { once: true })
    }
    const timer = globalThis.setTimeout(
      () => controller.abort(new Error('直播接口请求超时。')),
      12000,
    )
    let r: Response
    let json: any
    try {
      r = await request(url.href, {
        method: write ? 'POST' : 'GET',
        credentials: 'include',
        redirect: 'error',
        body: write ? fields : undefined,
        signal: controller.signal,
      })
      json = r.ok ? await r.json() : null
    } finally {
      globalThis.clearTimeout(timer)
      reads.signal.removeEventListener('abort', stopRead)
    }
    const code = r.ok ? json?.code : r.status
    if (code !== 0) {
      const msg = [-101, 401].includes(code)
        ? login
        : string(json?.message) || `直播接口请求失败（${code ?? '未知'}）。`
      if ([-101, -111, -352, -403, -412, -509, 401, 403, 412, 429].includes(code)) {
        set({ blocked: true, loaded: true, error: msg, pending: null })
      }
      // Recognized application errors are definite rejections; transport and JSON errors aren't.
      if (r.ok && Number.isInteger(code) && code !== -500) {
        throw Object.assign(new Error(msg), { rejected: true })
      }
      throw new Error(msg)
    }
    return json.data
  }
  const who = () => ({ uid, anchor_id: anchor })
  const list = async () => {
    const data = await api(`${elden}get_by_user`, { ...who(), with_history: 'true' })
    const cards = rows(data, 'prophets').map(readCard)
    const coins = number(data.user_smh_num)
    return { cards, coins: coins < 0 ? null : coins }
  }
  const load = async () => {
    if (!uid || !roomId) {
      set({ loaded: true, error: uid ? '当前页面不是直播间。' : login })
      return
    }
    const ticket = ++sequence
    try {
      if (!anchor) {
        const info = await api('/room/v1/Room/room_init', { id: roomId })
        if (!current()) {
          return
        }
        anchor = id(info?.uid)
        if (!anchor) {
          throw new Error('无法获取主播信息。')
        }
        try {
          const time = await api('/xlive/open-interface/v1/rtc/getTimestamp', {})
          const seconds = number(time?.timestamp)
          offset = seconds > 0 ? seconds * 1000 - now() : 0
        } catch {
          // The timestamp endpoint is optional; the server still enforces its deadline.
        }
      }
      if (!current() || state.blocked) {
        return
      }
      const data = await list()
      if (current() && ticket === sequence && !state.blocked) {
        let { notice } = state
        data.cards.forEach(card => {
          if (card.mine > 0 || card.status > 1) {
            writes.delete(key(card.id))
          }
          if (uncertain === card.id && card.mine > 0) {
            uncertain = ''
            notice = '已从直播间记录确认参与，等待结算。'
          }
        })
        set({ ...data, loaded: true, error: '', notice })
      }
    } catch (e) {
      if (ticket === sequence) {
        set({ loaded: true, error: message(e) })
      }
    }
  }
  const refresh = async () => {
    if (!current() || state.blocked || state.busy || state.pending) {
      return
    }
    if (!reading) {
      reading = load().finally(() => {
        reading = undefined
      })
    }
    await reading
  }
  const history = async () => {
    if (!current() || !uid || !roomId || state.blocked || readingHistory) {
      return readingHistory
    }
    set({ histories: null, historyError: '' })
    readingHistory = (async () => {
      try {
        // "hsitory_user" is the spelling used by the service.
        const data = await api(`${elden}hsitory_user`, { uid })
        const histories = rows(data, 'prophet_history')
          .slice(0, 100)
          .map(item => {
            const p = item?.prophet
            if (!p?.question) {
              throw new Error(invalid)
            }
            const answers = ['', string(p.question.answer_a), string(p.question.answer_b)]
            const delta = number(item.smh_num_change, NaN)
            return {
              id: id(p.prophet_id),
              question: string(p.question.question),
              answer: answers[number(p.correct_answer)] || '—',
              mine: answers[number(item.my_answer)] || '—',
              anchor: string(item.anchor_name),
              delta:
                number(p.prophet_status) === 3 &&
                number(item.my_answer) > 0 &&
                Number.isFinite(delta)
                  ? delta
                  : null,
              status: number(p.prophet_status),
              time: number(p.publish_time, 0),
            }
          })
        set({ histories, historyError: '' })
      } catch (e) {
        set({ histories: null, historyError: message(e) })
      }
    })().finally(() => {
      readingHistory = undefined
    })
    return readingHistory
  }
  const begin = (round: string, side: Side) => {
    const card = state.cards.find(c => c.id === round)
    if (!card || (side !== 1 && side !== 2) || !canJoin(card)) {
      return
    }
    set({
      notice: '',
      pending: {
        id: round,
        side,
        question: card.question,
        answer: side === 1 ? card.a : card.b,
        cost: card.cost,
        reward: reward(card, side, true),
      },
    })
  }
  const cancel = () => {
    if (!state.busy) {
      set({ pending: null })
    }
  }
  const confirm = async () => {
    const choice = state.pending
    if (!choice || state.busy || !current() || state.blocked) {
      return
    }
    const { side } = choice
    let sent = false
    const lock = key(choice.id)
    ++sequence
    set({ busy: true })
    try {
      if (!session.csrf()) {
        throw new Error(login)
      }
      const data = await list()
      if (!current() || state.blocked) {
        return
      }
      set({ ...data, error: '' })
      const card = data.cards.find(c => c.id === choice.id)
      if (
        !card ||
        !eligible(card) ||
        card.cost !== choice.cost ||
        card.question !== choice.question ||
        (side === 1 ? card.a : card.b) !== choice.answer
      ) {
        throw new Error('预言已变化或已截止，未提交。请重新查看。')
      }
      const balance = await api(`${elden}is_in_fans_group`, who())
      const coins = number(balance?.smh_num)
      if (coins < 0) {
        throw new Error('无法核实硬币余额，未提交。')
      }
      set({ coins })
      if (coins < choice.cost) {
        throw new Error('硬币不足，未提交。')
      }
      const csrf = session.csrf()
      if (!csrf || !eligible(card)) {
        throw new Error('登录状态或预言状态已变化，未提交。')
      }
      writes.add(lock)
      sent = true
      await api(
        `${elden}user_join`,
        {
          ...who(),
          prophet_id: card.id,
          answer: String(side),
          csrf,
          csrf_token: csrf,
          visit_id: '',
        },
        true,
      )
      set({ notice: '已参与预言，等待结算。' })
    } catch (e) {
      if (sent && !(e as { rejected?: boolean })?.rejected) {
        uncertain = choice.id
        set({ notice: '提交结果未知；请到「预言历史」核对，不会自动重试。' })
      } else {
        if (sent) {
          writes.delete(lock)
        }
        set({ notice: message(e) })
      }
    } finally {
      set({ busy: false, pending: null })
      if (sent && !state.blocked && current()) {
        await load()
      }
    }
  }
  return {
    get state() {
      return state
    },
    refresh,
    history,
    begin,
    cancel,
    confirm,
    remaining,
    canJoin,
    dispose: () => {
      reads.abort()
    },
  }
}
