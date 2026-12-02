<template>
  <div v-show="inRoom">
    <DefaultWidget
      icon="mdi-help-circle-outline"
      aria-haspopup="dialog"
      :aria-expanded="open ? 'true' : 'false'"
      @click="show"
    >
      直播预言
      <span
        v-if="active"
        class="be-live-prediction-dot"
        aria-label="有进行中的预言"
        title="有进行中的预言"
        >●</span
      >
    </DefaultWidget>
    <dialog
      ref="dialog"
      class="be-live-prediction"
      aria-labelledby="be-prediction-title"
      @close="closed"
      @cancel="escape"
    >
      <header>
        <h2 id="be-prediction-title">直播预言</h2>
        <button
          type="button"
          aria-label="关闭直播预言"
          :disabled="state && state.busy"
          @click="dialog.close()"
        >
          关闭
        </button>
      </header>
      <template v-if="state && open">
        <p class="be-prediction-wallet">我的硬币：{{ state.coins === null ? '—' : state.coins }}</p>
        <p v-if="state.notice" role="status">{{ state.notice }}</p>
        <template v-if="state.pending">
          <h3>确认参与预言？</h3>
          <p>{{ state.pending.question }}</p>
          <p>
            我的选择：<strong>{{ state.pending.answer }}</strong>
          </p>
          <p>
            门票：<strong>{{ state.pending.cost }} 硬币</strong>。确认后不能改选，猜错不退。
          </p>
          <p>猜对预计可得 {{ state.pending.reward }} 硬币，以实际结算为准。</p>
          <div class="be-prediction-actions">
            <button ref="cancelButton" type="button" :disabled="state.busy" @click="cancel">
              取消
            </button>
            <button
              type="button"
              class="primary"
              :disabled="state.busy || state.blocked"
              @click="submitChoice"
            >
              {{ state.busy ? '提交中…' : '确认参与' }}
            </button>
          </div>
        </template>
        <template v-else>
          <nav aria-label="查看预言">
            <button type="button" :aria-pressed="!historyView" @click="switchView(false)">
              本场预言
            </button>
            <button type="button" :aria-pressed="historyView" @click="switchView(true)">
              我的历史
            </button>
          </nav>
          <p v-if="!state.uid || state.error" role="status">
            {{ state.error || '请先登录哔哩哔哩，再刷新直播间。' }}
          </p>
          <template v-if="historyView && state.uid">
            <p v-if="state.historyError" role="status">{{ state.historyError }}</p>
            <p v-else-if="!state.histories">
              {{ state.blocked ? '当前无法读取历史。' : '正在读取历史…' }}
            </p>
            <p v-else-if="!state.histories.length">暂无预言历史。</p>
            <template v-else>
              <p>最近 {{ state.histories.length }} 条记录（最多 100 条）</p>
              <article v-for="(item, index) in state.histories" :key="item.id + ':' + index">
                <h3>{{ item.question }}</h3>
                <p>
                  {{ item.anchor }} · {{ statuses[item.status] || '状态未知'
                  }}<span v-if="item.time"> · {{ formatTime(item.time) }}</span>
                </p>
                <p>我的选择：{{ item.mine || '—' }} · 正确答案：{{ item.answer || '—' }}</p>
                <p>
                  硬币变动：{{
                    item.delta === null ? '—' : (item.delta > 0 ? '+' : '') + item.delta
                  }}
                </p>
              </article>
            </template>
          </template>
          <template v-if="!historyView && state.uid && !state.error">
            <p v-if="!state.loaded">正在读取本场预言…</p>
            <p v-else-if="!state.cards.length">本场暂无预言。</p>
            <article v-for="card in state.cards" :key="card.id">
              <h3>{{ card.question }}</h3>
              <p>
                {{
                  card.status === 1
                    ? seconds[card.id] > 0
                      ? '剩余 ' + duration(seconds[card.id])
                      : '已截止'
                    : statuses[card.status] || '状态未知'
                }}
                · 门票 {{ card.cost >= 0 ? card.cost : '—' }} 硬币
              </p>
              <p v-if="card.status === 3">{{ settlement(card) }}</p>
              <button
                v-for="side in sides"
                :key="side"
                type="button"
                class="be-prediction-option"
                :disabled="!canJoin(card) || !seconds[card.id] || state.busy || state.blocked"
                @click="choose(card.id, side)"
              >
                <strong>{{ side === 1 ? card.a : card.b }}</strong>
                <span v-if="card.mine === side">我的选择</span>
                <span v-if="card.correct === side">正确答案</span>
                <small
                  >{{ side === 1 ? card.countA : card.countB }} 人<span
                    v-if="
                      (card.status === 1 && seconds[card.id] > 0 && card.mine === 0) ||
                      ((card.status === 1 || card.status === 2) && card.mine === side)
                    "
                  >
                    · 猜对预计 {{ reward(card, side, card.mine === 0) }} 硬币</span
                  ></small
                >
              </button>
              <div class="be-prediction-legend" aria-hidden="true">
                <template v-if="card.countA || card.countB">
                  <span
                    >{{ card.a }} <b>{{ share(card, 1) }}</b></span
                  >
                  <span
                    >{{ card.b }} <b>{{ share(card, 2) }}</b></span
                  >
                </template>
                <span v-else>暂无投票</span>
              </div>
              <div
                class="be-prediction-split"
                role="img"
                :aria-label="`投票占比：${card.a} ${card.countA} 票，${card.b} ${card.countB} 票`"
              >
                <span :style="{ flexGrow: card.countA }"></span>
                <span :style="{ flexGrow: card.countB }"></span>
              </div>
            </article>
          </template>
        </template>
      </template>
    </dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { urlChange } from '@/core/observer'
import { getCsrf, getUID } from '@/core/utils'
import { DefaultWidget } from '@/ui'
import { createPredictionModel, reward } from './model'
import type { Card, PredictionState, Side } from './model'

const roomId = () => location.pathname.match(/^\/(?:blanc\/)?(\d+)\/?$/)?.[1] || ''
const statuses = ['未开始', '进行中', '等待结算', '已结束', '主播取消']
const sides: Side[] = [1, 2]
const formatTime = (epoch: number) => new Date(epoch * 1000).toLocaleString()
const duration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const share = (card: Card, side: Side) => {
  const total = card.countA + card.countB
  if (!total) {
    return '—'
  }
  const pctA = Math.round((100 * card.countA) / total)
  return `${side === 1 ? pctA : 100 - pctA}%`
}
const settlement = (card: Card) => {
  if (card.mine === 0) {
    return '未参与此题。'
  }
  if (![1, 2].includes(card.mine) || ![1, 2].includes(card.correct) || card.cost < 0) {
    return '请在「我的历史」核对结算。'
  }
  const correct = card.mine === card.correct
  const change = correct ? `+${reward(card, card.mine as Side, false)}` : `-${card.cost}`
  return `${correct ? '猜对了' : '猜错了'} · 预计硬币变动 ${change}，以个人历史为准。`
}
const dialog = ref<HTMLDialogElement>()
const cancelButton = ref<HTMLButtonElement>()
const open = ref(false)
const historyView = ref(false)
const inRoom = ref(false)
const state = shallowRef<PredictionState>()
const seconds = ref<Record<string, number>>({})
let model: ReturnType<typeof createPredictionModel>
let context = ''
let pollTimer = 0
let clockTimer = 0
let generation = 0
const events = new AbortController()
const active = computed(
  () =>
    !state.value?.error && state.value?.cards.some(c => c.status === 1 && seconds.value[c.id] > 0),
)
const updateClock = () => {
  seconds.value = Object.fromEntries(
    (state.value?.cards || []).map(c => [c.id, model.remaining(c)]),
  )
}
const stop = () => {
  generation++
  window.clearTimeout(pollTimer)
  window.clearInterval(clockTimer)
}
const checkContext = () => {
  const next = `${roomId()}:${getUID()}`
  if (context === next) {
    return false
  }
  stop()
  context = next
  model?.dispose()
  if (dialog.value?.open) {
    dialog.value.close()
  }
  open.value = false
  historyView.value = false
  inRoom.value = Boolean(roomId())
  model = createPredictionModel({
    roomId,
    uid: getUID,
    csrf: getCsrf,
    change: current => {
      state.value = { ...current }
      updateClock()
    },
  })
  state.value = { ...model.state }
  updateClock()
  return true
}
const restart = () => {
  stop()
  checkContext()
  if (!inRoom.value || document.hidden || state.value.blocked) {
    return
  }
  if (open.value) {
    clockTimer = window.setInterval(updateClock, 1000)
  }
  const run = generation
  const poll = async () => {
    if (checkContext()) {
      restart()
      return
    }
    await model.refresh()
    if (generation === run && !document.hidden && !state.value.blocked) {
      pollTimer = window.setTimeout(poll, open.value ? 4000 : 20000)
    }
  }
  poll()
}
const show = () => {
  checkContext()
  if (!inRoom.value || dialog.value.open) {
    return
  }
  open.value = true
  dialog.value.showModal()
  restart()
}
const closed = () => {
  if (!open.value || dialog.value?.open) {
    return
  }
  open.value = false
  historyView.value = false
  model.cancel()
  restart()
}
const choose = (id: string, side: Side) => {
  model.begin(id, side)
  nextTick(() => cancelButton.value?.focus())
}
const cancel = () => model.cancel()
const canJoin = (card: Card) => model.canJoin(card)
const submitChoice = () => model.confirm()
const escape = (event: Event) => {
  if (state.value.busy) {
    event.preventDefault()
  }
}
const switchView = (history: boolean) => {
  if (historyView.value === history) {
    return
  }
  historyView.value = history
  if (history && state.value.uid && !state.value.blocked) {
    model.history()
  }
}
onMounted(() => {
  urlChange(
    () => {
      if (checkContext()) {
        restart()
      }
    },
    { signal: events.signal },
  )
  document.addEventListener('visibilitychange', restart, { signal: events.signal })
})
onBeforeUnmount(() => {
  events.abort()
  stop()
  model?.dispose()
})
</script>
