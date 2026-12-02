import assert from 'node:assert/strict'
import test from 'node:test'
import { createPredictionModel, reward } from '../feature/model.ts'

test('browser platform methods receive the global object, not the feature loader proxy', async t => {
  const { session } = fixture()
  const hostFetch = session.fetch
  const receivers = []
  for (const name of ['setTimeout', 'clearTimeout', 'fetch']) {
    const original = name === 'fetch' ? hostFetch : globalThis[name]
    t.mock.method(globalThis, name, function (...args) {
      assert.equal(this, globalThis, name)
      receivers.push(name)
      return original.apply(this, args)
    })
  }
  const model = createPredictionModel({ ...session, fetch: undefined })
  await model.refresh()
  assert.equal(model.state.error, '')
  assert.equal(model.state.cards.length, 1)
  assert.deepEqual(new Set(receivers), new Set(['setTimeout', 'clearTimeout', 'fetch']))
})

test('hanging list, balance preflight and write time out; only a timed-out write needs reconciliation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const endpoint of ['get_by_user', 'is_in_fans_group', 'user_join']) {
    const { s, model, writes } = fixture()
    await model.refresh()
    const started = promiseGate()
    s.hooks[endpoint] = () => {
      const { signal } = s.calls.at(-1)
      started.resolve()
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    }
    if (endpoint !== 'get_by_user') model.begin(s.room, 1)
    const job = endpoint === 'get_by_user' ? model.refresh() : model.confirm()
    await started.promise
    t.mock.timers.tick(12000)
    await job
    assert.equal(model.state.busy, false)
    assert.equal(model.state.pending, null)
    if (endpoint === 'user_join') {
      assert.match(model.state.notice, /结果未知/)
      assert.equal(model.canJoin(model.state.cards[0]), false)
      await model.confirm()
      assert.equal(writes().length, 1)
    } else {
      assert.match(model.state.notice || model.state.error, /超时/)
      assert.equal(writes().length, 0)
    }
  }
})

let serial = 100
const ok = data => Response.json({ code: 0, data })
const promiseGate = () => {
  let resolve
  const promise = new Promise(r => {
    resolve = r
  })
  return { promise, resolve }
}
function fixture() {
  const room = String(++serial)
  const s = {
    room,
    uid: '918',
    csrf: 'local-fixture',
    time: 1_000_000,
    cards: [],
    calls: [],
    hooks: {},
    balance: 5,
    history: [],
    updates: [],
  }
  const row = {
    prophet: {
      prophet_id: room,
      question: { question: '谁先到？', answer_a: '甲', answer_b: '乙' },
      answer_count: { a: 1, b: 4 },
      smh_spend: 2,
      prophet_status: 1,
      correct_answer: 0,
      count_down_time: 1_060,
      publish_time: 900,
    },
    my_answer: 0,
  }
  s.cards.push(row)
  const session = {
    roomId: () => s.room,
    uid: () => s.uid,
    csrf: () => s.csrf,
    now: () => s.time,
    change: state => s.updates.push(state),
    fetch: async (input, init) => {
      const url = new URL(input)
      assert.equal(url.origin, 'https://api.live.bilibili.com')
      assert.equal(init.credentials, 'include')
      const name = url.pathname.split('/').at(-1)
      s.calls.push({ name, params: url.searchParams, ...init })
      if (s.hooks[name]) return s.hooks[name]()
      switch (name) {
        case 'room_init':
          return ok({ uid: room })
        case 'getTimestamp':
          return ok({ timestamp: 1000 })
        case 'get_by_user':
          return ok({ prophets: s.cards, user_smh_num: s.balance })
        case 'is_in_fans_group':
          return ok({ smh_num: s.balance })
        case 'hsitory_user':
          return ok({ prophet_history: s.history })
        case 'user_join':
          row.my_answer = 1
          return ok(null)
        default:
          throw new Error('Unexpected request: ' + name)
      }
    },
  }
  const model = createPredictionModel(session)
  return { s, row, model, session, writes: () => s.calls.filter(c => c.method === 'POST') }
}

test('room discovery, list, server clock, estimate, history', async () => {
  const { model, s, row, writes } = fixture()
  s.time += 20_000
  const t = model.refresh()
  await Promise.all([t, model.refresh()])
  assert.deepEqual(
    s.calls.map(c => c.name),
    ['room_init', 'getTimestamp', 'get_by_user'],
  )
  assert.equal(s.calls[2].params.get('anchor_id'), s.room)
  const card = model.state.cards[0]
  assert.equal(card.id, s.room)
  assert.equal(model.remaining(card), 60)
  assert.equal(reward(card, 1, true), 4)
  assert.equal(reward(card, 1, false), 8)
  assert.equal(model.state.coins, 5)
  assert.equal(model.canJoin(card), true)
  s.history = [
    {
      ...row,
      my_answer: 2,
      prophet: { ...row.prophet, prophet_status: 3, correct_answer: 1 },
      anchor_name: '主播',
      smh_num_change: -2,
    },
  ]
  await model.history()
  assert.deepEqual(model.state.histories[0], {
    id: s.room,
    question: '谁先到？',
    mine: '乙',
    answer: '甲',
    delta: -2,
    anchor: '主播',
    time: 900,
    status: 3,
  })
  assert.equal(writes().length, 0)
})

test('only a confirmed choice can charge; repeated events submit once with same-site session', async () => {
  const { model, s, writes } = fixture()
  await model.refresh()
  model.begin(s.room, 1)
  assert.equal(model.state.pending.cost, 2)
  model.begin(s.room, 2)
  assert.equal(model.state.pending.side, 1)
  model.cancel()
  await model.confirm()
  assert.equal(writes().length, 0)
  model.begin(s.room, 1)
  await Promise.all([model.confirm(), model.confirm()])
  assert.equal(writes().length, 1)
  assert.deepEqual(Object.fromEntries(writes()[0].body), {
    uid: s.uid,
    anchor_id: s.room,
    prophet_id: s.room,
    answer: '1',
    csrf: 'local-fixture',
    csrf_token: 'local-fixture',
    visit_id: '',
  })
  assert.equal(model.state.cards[0].mine, 1)
  assert.equal(model.state.pending, null)
  assert.equal(model.canJoin(model.state.cards[0]), false)
})

for (const reason of [
  'cost',
  'expired',
  'selection',
  'question',
  'answer',
  'balance',
  'closed',
  'missing',
  'csrf',
  'room',
  'account',
  'dispose',
]) {
  test('does not submit when ' + reason + ' changes after opening confirmation', async () => {
    const { model, s, row, writes } = fixture()
    await model.refresh()
    model.begin(s.room, 1)
    switch (reason) {
      case 'cost':
        row.prophet.smh_spend++
        break
      case 'expired':
        s.time = 1_060_000
        break
      case 'selection':
        row.my_answer = 2
        break
      case 'question':
        row.prophet.question.question = '变更'
        break
      case 'answer':
        row.prophet.question.answer_a = '变更'
        break
      case 'balance':
        s.balance = 1
        break
      case 'closed':
        row.prophet.prophet_status = 4
        break
      case 'missing':
        s.cards = []
        break
      case 'csrf':
        s.csrf = ''
        break
      case 'room':
        s.room = '999'
        break
      case 'account':
        s.uid = ''
        break
      case 'dispose':
        model.dispose()
        break
    }
    await model.confirm()
    assert.equal(writes().length, 0)
  })
}

test('room/account/page lifetime and expiry also checked after await and immediately before POST', async () => {
  for (const reason of ['room', 'account', 'dispose', 'expired', 'csrf']) {
    const { model, s, writes } = fixture()
    await model.refresh()
    model.begin(s.room, 1)
    const gate = promiseGate(),
      started = promiseGate()
    s.hooks.is_in_fans_group = () => {
      started.resolve()
      return gate.promise
    }
    const job = model.confirm()
    await started.promise
    const updateCount = s.updates.length
    if (reason === 'room') s.room += '1'
    else if (reason === 'account') s.uid = ''
    else if (reason === 'dispose') model.dispose()
    else if (reason === 'expired') s.time += 70_000
    else s.csrf = ''
    gate.resolve(ok({ smh_num: 10 }))
    await job
    assert.equal(writes().length, 0)
    if (['room', 'account', 'dispose'].includes(reason)) assert.equal(s.updates.length, updateCount)
  }
})

test('unknown write outcome never retries, including after remount; reconciles from confirmed record', async () => {
  const { model, s, row, session, writes } = fixture()
  await model.refresh()
  model.begin(s.room, 1)
  s.hooks.user_join = () => {
    throw new Error('connection closed')
  }
  await model.confirm()
  assert.match(model.state.notice, /结果未知/)
  assert.equal(model.canJoin(model.state.cards[0]), false)
  const remounted = createPredictionModel(session)
  await remounted.refresh()
  remounted.begin(s.room, 1)
  await remounted.confirm()
  assert.equal(remounted.state.pending, null)
  assert.equal(writes().length, 1)
  row.my_answer = 1
  await model.refresh()
  assert.match(model.state.notice, /已从直播间记录确认参与/)
  assert.equal(model.state.cards[0].mine, 1)
})

test('history failure is not an empty history; server denial stops further requests', async () => {
  const { model, s } = fixture()
  await model.refresh()
  s.hooks.hsitory_user = () => Response.json({ code: -400, message: '历史查询失败' })
  await model.history()
  assert.equal(model.state.histories, null)
  assert.match(model.state.historyError, /历史查询失败/)
  s.hooks.get_by_user = () => new Response(null, { status: 429 })
  await model.refresh()
  const count = s.calls.length
  assert.equal(model.state.blocked, true)
  assert.match(model.state.error, /429/)
  await model.refresh()
  await model.history()
  assert.equal(s.calls.length, count)
})

test('unknown schema and missing price cannot charge; the guest and the host cannot participate', async () => {
  const { session, s, row, model, writes } = fixture()
  s.hooks.get_by_user = () => ok({ unexpected: [] })
  await model.refresh()
  assert.match(model.state.error, /无法识别/)
  delete s.hooks.get_by_user
  delete row.prophet.smh_spend
  await model.refresh()
  assert.equal(model.canJoin(model.state.cards[0]), false)
  row.prophet.smh_spend = 2
  s.uid = s.room
  const host = createPredictionModel(session)
  await host.refresh()
  assert.equal(host.canJoin(host.state.cards[0]), false)
  s.uid = ''
  const guest = createPredictionModel(session)
  const count = s.calls.length
  await guest.refresh()
  await guest.history()
  assert.match(guest.state.error, /登录/)
  assert.equal(s.calls.length, count)
  assert.equal(writes().length, 0)
})
