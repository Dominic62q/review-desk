<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import Icon from './Icon.vue';
import AgentRow from './AgentRow.vue';
import RunTree from './RunTree.vue';
import StatusChip from './StatusChip.vue';
import { chat, stop, type Chat, type Tool } from '../chat';
import { describe } from '../steps';
import { plain } from '../md';
import { fmtT, clock } from '../format';
import { useNow } from '../ui';
import { openRun, type Agent, type Run } from '../run';
import { openInDesk } from '../store';
import type { ReviewRow } from '../types';

const props = defineProps<{ chat?: Chat }>();
const now = useNow();
const tab = ref<'run' | 'reviews'>('run');

// ---- the latest turn: everything after the last message you sent ----
const turn = computed(() => {
  const c = props.chat;
  if (!c) return null;
  let i = c.msgs.length - 1;
  while (i >= 0 && (c.msgs[i].role !== 'user' || (c.msgs[i] as { pending?: boolean }).pending)) i--;
  if (i < 0) return null;
  const user = c.msgs[i] as Extract<typeof c.msgs[number], { role: 'user' }>;
  const after = c.msgs.slice(i + 1);
  const tools: Tool[] = [];
  let answer = '';
  let tokens = 0;
  let t1 = 0;
  let model = c.model;
  let writing = false;
  let thinking = false;
  for (const m of after) {
    if (m.role !== 'assistant') continue;
    tokens += m.tokens;
    t1 = Math.max(t1, m.t1 ?? 0);
    if (m.model) model = m.model;
    for (const p of m.parts) {
      if (p.kind === 'tool') tools.push(p.tool);
      else if (p.kind === 'text') {
        if (p.text.trim()) answer = p.text;
        writing = !p.done;
      } else thinking = !p.done;
    }
  }
  const end = after.filter((m) => m.role === 'note').pop() as { tone: string } | undefined;
  return { user, tools, answer, tokens, t0: user.time, t1, model, writing, thinking, outcome: end?.tone === 'bad' ? 'failed' : end?.tone === 'stop' ? 'stopped' : '' };
});

// Animate only what happens while you watch; old turns appear settled.
const liveFor = ref('');
watch(
  () => [props.chat?.id, props.chat?.busy] as const,
  ([id, busy]) => {
    if (busy && id) liveFor.value = id;
  },
  { immediate: true },
);
const live = computed(() => !!props.chat && liveFor.value === props.chat.id);

const agent = computed<Agent | null>(() => {
  const t = turn.value;
  const c = props.chat;
  if (!t || !c) return null;
  const waiting = c.asks.map((a) => a.toolId);
  const steps = t.tools.map((tool) => {
    const d = describe(tool);
    const wait = waiting.includes(tool.id);
    return {
      k: tool.id,
      tool: tool.name,
      verb: wait ? `Waiting for you: ${d.verb}` : d.verb,
      detail: d.detail,
      icon: wait ? 'shield' : tool.status === 'err' ? 'warn' : d.icon,
      state: wait ? ('warn' as const) : tool.status === 'err' ? ('err' as const) : tool.status === 'run' || tool.status === 'input' ? ('run' as const) : ('done' as const),
    };
  });
  return {
    id: 'desk', role: 'desk', title: 'Desk agent', model: t.model || chat.draftModel,
    state: c.busy ? 'run' : t.outcome === 'failed' ? 'failed' : t.outcome === 'stopped' ? 'stopped' : 'done',
    steps: steps.slice(-6), nSteps: steps.length, t0: t.t0, t1: c.busy ? undefined : t.t1 || t.t0,
  };
});
const result = computed(() => {
  const a = agent.value;
  if (!a) return undefined;
  if (a.state === 'failed') return { text: 'Failed', tone: 'bad' as const };
  if (a.state === 'stopped') return { text: 'Stopped', tone: 'idle' as const };
  return { text: a.nSteps ? `Done, ${a.nSteps} tool ${a.nSteps === 1 ? 'call' : 'calls'}` : 'Done', tone: '' as const };
});

const pill = computed(() => {
  const c = props.chat;
  const t = turn.value;
  if (!c || !t) return { text: 'Idle', tone: 'plan' };
  if (c.asks.length) return { text: 'Needs your OK', tone: 'ask' };
  if (c.busy) {
    const w = t.tools.filter((x) => x.status === 'run' || x.status === 'input').length;
    if (w) return { text: 'Working', tone: 'work' };
    if (t.writing) return { text: 'Writing', tone: 'work' };
    if (t.thinking) return { text: 'Thinking', tone: 'plan' };
    return { text: t.tools.length ? 'Working' : 'Planning', tone: t.tools.length ? 'work' : 'plan' };
  }
  if (t.outcome === 'failed') return { text: 'Failed', tone: 'err' };
  if (t.outcome === 'stopped') return { text: 'Stopped', tone: 'plan' };
  return { text: 'Done', tone: 'done' };
});
const sub = computed(() => {
  const c = props.chat;
  if (!c) return 'Ready';
  if (c.asks.length) return 'Waiting for your approval';
  if (c.busy) return turn.value?.writing ? 'Writing the answer' : '1 agent';
  return turn.value ? 'Finished' : 'Ready';
});
const fmtTok = (n: number) => (n < 1000 ? String(n) : (n / 1000).toFixed(1) + 'k');
const metrics = computed(() => {
  const t = turn.value;
  const c = props.chat;
  if (!t || !c) return { time: '—', tools: '—', tokens: '—' };
  return { time: fmtT((c.busy ? now.value : t.t1 || t.t0) - t.t0), tools: String(t.tools.length), tokens: t.tokens ? fmtTok(t.tokens) : '—' };
});
const words = computed(() => (turn.value?.answer ? plain(turn.value.answer).split(' ') : []));

// ---- reviews this chat started ----
const reviews = computed(() => (props.chat ? chat.reviews.filter((r) => r.chatSession === props.chat!.id) : []));
const reviewFor = (tool: Tool): ReviewRow | undefined => {
  const id = tool.output.match(/\b(rv_\w+)/)?.[1];
  return id ? chat.reviews.find((r) => r.id === id) : undefined;
};
const kids = computed(() => (turn.value?.tools ?? []).filter((t) => /start_review$/.test(t.name)).map((t) => ({ tool: t, review: reviewFor(t) })));
const chosen = ref('');
const selected = computed(() => reviews.value.find((r) => r.id === chosen.value) ?? reviews.value[0]);
const run = shallowRef<Run | null>(null);
watch(() => selected.value?.id, (id) => (run.value = id ? openRun(id) : null), { immediate: true });
const reviewing = computed(() => reviews.value.some((r) => r.status === 'running' || r.status === 'queued'));
function showReview(id?: string) {
  if (id) chosen.value = id;
  tab.value = 'reviews';
}
watch(() => props.chat?.id, () => {
  chosen.value = '';
  tab.value = 'run';
});
const scroller = ref<HTMLElement | null>(null);
const label = (r: ReviewRow) => `${r.repo.split('/')[1]}#${r.pr}`;
</script>

<template>
  <section class="cv-panel">
    <div class="tabs">
      <button type="button" class="tab" :class="{ on: tab === 'run' }" @click="tab = 'run'">Run <i class="live" :class="{ on: chat && props.chat?.busy }" /></button>
      <button type="button" class="tab" :class="{ on: tab === 'reviews' }" @click="tab = 'reviews'">Reviews<span v-if="reviews.length" class="n">{{ reviews.length }}</span><i class="live" :class="{ on: reviewing }" /></button>
    </div>

    <div v-show="tab === 'run'" class="pbody">
      <div class="card" :class="{ animate: live }">
        <div class="c-head">
          <div class="c-ico"><Icon name="run" /></div>
          <div class="c-tt"><b>Agent run</b><span>{{ sub }}</span></div>
          <div class="pill" :data-tone="pill.tone"><i class="dot" /><Transition name="chipswap" mode="out-in"><span :key="pill.text">{{ pill.text }}</span></Transition></div>
        </div>
        <div class="c-body">
          <div v-if="!turn" class="c-empty">Each reply shows up here as it runs: the steps the agent takes, the reviews it starts, and the answer.</div>
          <template v-else>
            <div :key="turn.user.id" class="task"><i /><span>{{ turn.user.text }}</span></div>
            <AgentRow v-if="agent" :key="'a' + turn.user.id" :agent="agent" :now="now" :live="live" :result="result">
              <div v-if="kids.length" class="kids">
                <div v-for="k in kids" :key="k.tool.id" class="kid">
                  <button type="button" class="kid-rv" @click="showReview(k.review?.id)">
                    <span class="a-ico" :class="{ idle: !k.review }"><Icon :name="k.review && (k.review.status === 'running' || k.review.status === 'queued') ? 'spin' : 'eye'" /></span>
                    <span class="a-tt"><b>Review of {{ k.review ? label(k.review) : describe(k.tool).detail }}</b><span class="a-sub">Runs in the background · open to watch</span></span>
                    <StatusChip v-if="k.review" :review="k.review" />
                  </button>
                </div>
              </div>
            </AgentRow>
            <div v-if="words.length" :key="'w' + turn.user.id" class="ans">
              <div class="ans-h"><span class="a-ico" :class="{ ok: !turn.writing }"><Icon :name="turn.writing ? 'spin' : 'check'" /></span><span>{{ turn.writing ? 'Writing answer' : 'Answer' }}</span></div>
              <p><span v-for="(w, i) in words" :key="i" class="w">{{ w + ' ' }}</span></p>
            </div>
          </template>
        </div>
        <div class="c-foot">
          <div class="m"><span>Time</span><b>{{ metrics.time }}</b></div>
          <div class="m"><span>Tools</span><b>{{ metrics.tools }}</b></div>
          <div class="m"><span>Tokens</span><b>{{ metrics.tokens }}</b></div>
          <button v-if="props.chat?.busy" type="button" class="btn ghost" @click="stop(props.chat!.id)">Stop</button>
        </div>
      </div>
    </div>

    <div v-show="tab === 'reviews'" class="pbody">
      <div v-if="!reviews.length" class="c-empty" style="margin: 16px">Reviews you start from this chat appear here, live.</div>
      <template v-else>
        <div class="runs rv-pills">
          <button v-for="r in reviews.slice(0, 8)" :key="r.id" type="button" :class="{ on: r.id === selected?.id }" @click="chosen = r.id">{{ label(r) }} · {{ clock(r.created) }}</button>
        </div>
        <div v-if="selected" class="rv-head">
          <b>{{ selected.repo }} #{{ selected.pr }}</b>
          <button type="button" class="btn ghost sm" @click="openInDesk(selected.repo, selected.pr)">Open in PR desk</button>
        </div>
        <div ref="scroller" class="d-scroll rv-scroll">
          <RunTree v-if="run && selected" :key="selected.id" :run="run" :pr="selected.pr" :now="now" :scroller="scroller" />
        </div>
      </template>
    </div>
  </section>
</template>