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
      <header class="be-prediction-header">
        <h2 id="be-prediction-title">预言</h2>
        <button
          type="button"
          class="be-prediction-help"
          aria-label="预言规则"
          title="预言规则"
          :disabled="state && !!state.pending"
          :aria-expanded="helpOpen ? 'true' : 'false'"
          @click="toggleHelp"
        >
          ?
        </button>
        <button
          type="button"
          class="be-prediction-close"
          aria-label="关闭直播预言"
          title="关闭"
          :disabled="state && state.busy"
          @click="dialog.close()"
        >
          ×
        </button>
      </header>
      <template v-if="state && open">
        <p class="be-prediction-rules">
          参与规则：消耗一定硬币作为预言门票，预言正确会获得额外的硬币奖励
        </p>
        <div
          ref="scrollPane"
          class="be-prediction-scroll"
          tabindex="-1"
          role="region"
          aria-label="预言内容"
        >
          <p v-if="state.notice" role="status">{{ state.notice }}</p>
          <section
            v-if="helpOpen"
            class="be-prediction-guide"
            aria-labelledby="be-prediction-guide-title"
          >
            <h3 id="be-prediction-guide-title" ref="guideTitle" tabindex="-1">预言和硬币</h3>
            <p>
              每道预言的门票由主播设定。选择答案后，还需确认才会提交并消耗门票硬币。每题只能选一边，不能改选。
            </p>
            <p>
              猜对可获得硬币奖励，猜错不退门票。预计奖励随参与人数变化，请以预言历史中的实际结算为准。
            </p>
            <button type="button" @click="closeHelp">收起说明</button>
          </section>
          <section
            v-else-if="state.pending"
            class="be-prediction-confirm"
            aria-labelledby="be-prediction-confirm-title"
          >
            <h3 id="be-prediction-confirm-title">确认参与预言？</h3>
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
          </section>
          <template v-else>
            <p v-if="!state.uid || state.error" role="status">
              {{ state.error || '请先登录哔哩哔哩，再刷新直播间。' }}
            </p>
            <template v-if="historyView && state.uid">
              <h3>预言历史</h3>
              <p v-if="state.historyError" role="status">{{ state.historyError }}</p>
              <p v-else-if="!state.histories">
                {{ state.blocked ? '当前无法读取历史。' : '正在读取历史…' }}
              </p>
              <p v-else-if="!state.histories.length">暂无预言历史。</p>
              <template v-else>
                <p>最近 {{ state.histories.length }} 条记录（最多 100 条）</p>
                <article
                  v-for="(item, index) in state.histories"
                  :key="item.id + ':' + index"
                  class="be-prediction-card be-prediction-record"
                >
                  <h3>{{ item.question }}</h3>
                  <p>
                    {{ item.anchor }} · {{ statuses[item.status] || '状态未知'
                    }}<span v-if="item.time"> · {{ formatTime(item.time) }}</span>
                  </p>
                  <p>
                    我的选择：{{ item.mine || '—' }} · 正确答案：{{
                      item.status === 3 ? item.answer || '—' : '—'
                    }}
                  </p>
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
              <article v-for="card in state.cards" :key="card.id" class="be-prediction-card">
                <div class="be-prediction-heading">
                  <h3>{{ card.question }}</h3>
                  <p class="be-prediction-meta">
                    <span v-if="card.status === 1 && seconds[card.id] > 0"
                      >门票 {{ card.cost >= 0 ? card.cost : '—' }} 硬币<br />{{
                        duration(seconds[card.id])
                      }}
                      截止</span
                    >
                    <span v-else>{{
                      card.status === 1 ? '已截止' : statuses[card.status] || '状态未知'
                    }}</span>
                  </p>
                </div>
                <div class="be-prediction-options">
                  <button
                    v-for="side in sides"
                    :key="side"
                    type="button"
                    class="be-prediction-option"
                    :data-side="side === 1 ? 'a' : 'b'"
                    :data-key="`${card.id}:${side}`"
                    :class="{
                      'is-selected': card.mine === side,
                      'is-correct': card.status === 3 && card.correct === side,
                    }"
                    :aria-pressed="card.mine === side ? 'true' : 'false'"
                    :disabled="!canJoin(card) || !seconds[card.id] || state.busy || state.blocked"
                    @click="choose(card.id, side, $event)"
                  >
                    <strong>{{ side === 1 ? card.a : card.b }}</strong>
                    <span
                      v-if="card.mine === side"
                      class="be-prediction-tag be-prediction-selected"
                    >
                      <span aria-hidden="true">✓</span
                      ><span class="be-prediction-sr-only">我的选择</span>
                    </span>
                    <span
                      v-if="card.status === 3 && card.correct === side"
                      class="be-prediction-tag"
                      >正确答案</span
                    >
                    <small
                      v-if="
                        (card.status === 1 && seconds[card.id] > 0 && card.mine === 0) ||
                        ((card.status === 1 || card.status === 2) && card.mine === side)
                      "
                      >预言成功得 {{ reward(card, side, card.mine === 0) }} 硬币</small
                    >
                  </button>
                  <span class="be-prediction-vs" aria-hidden="true">VS</span>
                </div>
                <div
                  class="be-prediction-tally"
                  :class="{
                    'has-both': card.countA > 0 && card.countB > 0,
                    'is-empty': !card.countA && !card.countB,
                  }"
                  role="img"
                  :title="voteSummary(card)"
                  :aria-label="voteSummary(card)"
                >
                  <div class="be-prediction-split" aria-hidden="true">
                    <span :style="{ flexGrow: card.countA }"></span>
                    <span :style="{ flexGrow: card.countB }"></span>
                  </div>
                  <div class="be-prediction-counts" aria-hidden="true">
                    <span>{{ card.countA }}</span
                    ><span>{{ card.countB }}</span>
                  </div>
                  <small
                    v-if="!card.countA && !card.countB"
                    class="be-prediction-empty-votes"
                    aria-hidden="true"
                    >暂无投票</small
                  >
                </div>
                <p v-if="card.status === 3">{{ settlement(card) }}</p>
              </article>
            </template>
          </template>
        </div>
        <footer class="be-prediction-footer">
          <span class="be-prediction-wallet"
            ><span class="be-prediction-sr-only">硬币余额：</span
            ><span class="be-prediction-coin" aria-hidden="true">币</span>
            {{ state.coins === null ? '—' : state.coins }}</span
          >
          <button
            type="button"
            class="be-prediction-coins-help"
            :aria-expanded="helpOpen ? 'true' : 'false'"
            :disabled="!!state.pending"
            @click="toggleHelp"
          >
            了解硬币
          </button>
          <button
            type="button"
            class="be-prediction-history-toggle"
            :disabled="!!state.pending"
            @click="switchView(!historyView)"
          >
            {{ historyView ? '返回本场' : '预言历史' }}
          </button>
        </footer>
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
const voteSummary = (card: Card) =>
  `投票占比：${card.a} ${card.countA} 票（${share(card, 1)}），${card.b} ${card.countB} 票（${share(
    card,
    2,
  )}）`
const settlement = (card: Card) => {
  if (card.mine === 0) {
    return '未参与此题。'
  }
  if (![1, 2].includes(card.mine) || ![1, 2].includes(card.correct) || card.cost < 0) {
    return '请在「预言历史」核对结算。'
  }
  const correct = card.mine === card.correct
  const change = correct ? `+${reward(card, card.mine as Side, false)}` : `-${card.cost}`
  return `${correct ? '猜对了' : '猜错了'} · 预计硬币变动 ${change}，以个人历史为准。`
}
const dialog = ref<HTMLDialogElement>()
const cancelButton = ref<HTMLButtonElement>()
const guideTitle = ref<HTMLElement>()
const scrollPane = ref<HTMLElement>()
const helpOpen = ref(false)
let helpTrigger: HTMLButtonElement
let choiceTrigger: HTMLButtonElement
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
  helpOpen.value = false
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
  helpOpen.value = false
  model.cancel()
  restart()
}
const choose = (id: string, side: Side, event: MouseEvent) => {
  choiceTrigger = event.currentTarget as HTMLButtonElement
  model.begin(id, side)
  nextTick(() => cancelButton.value?.focus())
}
const cancel = () => {
  model.cancel()
  nextTick(() => {
    const options = scrollPane.value?.querySelectorAll<HTMLButtonElement>('.be-prediction-option')
    const target = Array.from(options || []).find(
      button => !button.disabled && button.dataset.key === choiceTrigger?.dataset.key,
    )
    ;(target || scrollPane.value)?.focus()
  })
}
const canJoin = (card: Card) => model.canJoin(card)
const submitChoice = async () => {
  await model.confirm()
  if (dialog.value?.open) {
    scrollPane.value?.focus()
  }
}
const closeHelp = () => {
  helpOpen.value = false
  nextTick(() => helpTrigger?.focus())
}
const toggleHelp = (event: MouseEvent) => {
  if (helpOpen.value) {
    closeHelp()
    return
  }
  helpTrigger = event.currentTarget as HTMLButtonElement
  helpOpen.value = true
  nextTick(() => guideTitle.value?.focus())
}
const escape = (event: Event) => {
  if (state.value.busy) {
    event.preventDefault()
  } else if (helpOpen.value) {
    event.preventDefault()
    closeHelp()
  } else if (state.value.pending) {
    event.preventDefault()
    cancel()
  }
}
const switchView = (history: boolean) => {
  if (historyView.value === history) {
    return
  }
  helpOpen.value = false
  historyView.value = history
  nextTick(() => {
    scrollPane.value?.scrollTo(0, 0)
    scrollPane.value?.focus()
  })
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
