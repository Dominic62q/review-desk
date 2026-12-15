<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import Icon from './Icon.vue';
import Composer from './Composer.vue';
import ApprovalCard from './ApprovalCard.vue';
import { chat, send, setModel, stop, type Chat, type Msg, type Part, type Tool } from '../chat';
import { describe, past } from '../steps';
import { md } from '../md';
import { fmtT } from '../format';
import { state } from '../store';

const props = defineProps<{ chat?: Chat }>();
const draft = ref('');

type Seg = { k: string; kind: 'think' | 'text'; part: Extract<Part, { kind: 'reasoning' | 'text' }> } | { k: string; kind: 'tools'; tools: Tool[] };
type Block =
  | { k: string; kind: 'user' | 'note'; m: Msg }
  | { k: string; kind: 'turn'; segs: Seg[]; live: boolean };

// Consecutive assistant messages make one turn; inside it, consecutive tool calls make one group.
const blocks = computed<Block[]>(() => {
  const c = props.chat;
  if (!c) return [];
  const out: Block[] = [];
  let turn: Extract<Block, { kind: 'turn' }> | null = null;
  for (const m of c.msgs) {
    if (m.role !== 'assistant') {
      turn = null;
      out.push({ k: m.id, kind: m.role, m });
      continue;
    }
    if (!turn) out.push((turn = { k: m.id, kind: 'turn', segs: [], live: false }));
    for (const p of m.parts) {
      if (p.kind === 'tool') {
        const last = turn.segs[turn.segs.length - 1];
        if (last?.kind === 'tools') last.tools.push(p.tool);
        else turn.segs.push({ k: p.k, kind: 'tools', tools: [p.tool] });
      } else if (p.kind === 'reasoning') {
        // Model thinking is never shown, only a "Thinking" label while it happens.
        if (!p.done) turn.segs.push({ k: m.id + p.k, kind: 'think', part: p });
      } else if (p.text.trim() || !p.done) turn.segs.push({ k: m.id + p.k, kind: 'text', part: p });
    }
  }
  // A "Thinking" label only makes sense while nothing has come after it.
  for (const b of out) if (b.kind === 'turn') b.segs = b.segs.filter((s, i) => s.kind !== 'think' || i === b.segs.length - 1);
  const last = out[out.length - 1];
  if (last?.kind === 'turn' && c.busy) last.live = true;
  return out;
});
const working = computed(() => {
  const c = props.chat;
  if (!c?.busy || c.asks.length) return '';
  const last = blocks.value[blocks.value.length - 1];
  if (!last || last.kind !== 'turn' || !last.segs.length) return 'Working';
  const s = last.segs[last.segs.length - 1];
  if (s.kind === 'tools') return runningTool(s.tools) ? '' : 'Working';
  return s.part.done ? 'Working' : '';
});

const open = reactive<Record<string, boolean>>({});
const toggle = (k: string, live = false) => (open[k] = !(open[k] ?? live));
const isOpen = (k: string, live: boolean) => open[k] ?? live;
const runningTool = (tools: Tool[]) => tools.find((t) => t.status === 'run' || t.status === 'input');
const toolLine = (t: Tool) => {
  const d = describe(t);
  const verb = t.status === 'run' || t.status === 'input' ? d.verb : past(d.verb);
  return d.detail ? `${verb} ${d.detail}` : verb;
};
const groupLabel = (tools: Tool[]) => {
  const n = tools.length;
  const failed = tools.filter((t) => t.status === 'err').length;
  return `${n} ${n === 1 ? 'step' : 'steps'}${failed ? ` · ${failed} failed` : ''}`;
};

// Stay at the bottom while new text arrives, unless the user scrolled up to read.
const scroller = ref<HTMLElement | null>(null);
let pinned = true;
const onScroll = () => {
  const el = scroller.value;
  if (el) pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
};
const growth = computed(() => {
  const c = props.chat;
  if (!c) return '';
  const m = c.msgs[c.msgs.length - 1];
  const tail = m?.role === 'assistant' ? m.parts.map((p) => (p.kind === 'tool' ? p.tool.status : p.text.length)).join(',') : '';
  return `${c.id}:${c.msgs.length}:${tail}:${c.asks.length}:${c.busy}`;
});
let frame = 0;
watch(growth, async () => {
  if (!pinned || frame) return;
  await nextTick();
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
  });
});
watch(
  () => props.chat?.id,
  async () => {
    pinned = true;
    await nextTick();
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
  },
);

const SUGGEST = computed(() => {
  const repo = state.repo || 'my main project';
  return [`What needs review in ${repo}?`, `Review the newest open PR in ${repo}`, 'Which reviews ran today, and what did they find?', 'Show my pinned models'];
});
const model = computed(() => props.chat?.model || chat.draftModel);
async function submit(text: string) {
  draft.value = '';
  pinned = true;
  if (!(await send(text)) && !draft.value) draft.value = text;
}
</script>

<template>
  <main class="cv-chat">
    <div class="chat-h">
      <span>Desk agent</span><span>/</span><b>{{ chat.current ? props.chat?.title || 'New chat' : 'New chat' }}</b>
    </div>
    <div ref="scroller" class="chat-b" @scroll.passive="onScroll">
      <div v-if="!props.chat" class="cv-hello">
        <div class="big"><Icon name="chat" /></div>
        <b>What should we look at?</b>
        <p>Ask about pull requests, start a review, or read a report. Changes and commands always ask you first.</p>
        <div class="sugs">
          <button v-for="s in SUGGEST" :key="s" type="button" @click="draft = s">{{ s }}</button>
        </div>
      </div>
      <div v-else-if="props.chat.loading && !props.chat.loaded" class="cv-loading"><div class="skel" style="height: 40px; width: 55%; margin-left: auto" /><div class="skel" style="height: 72px" /></div>
      <div v-else-if="props.chat.error" class="failbox">Could not load this chat: {{ props.chat.error }}</div>

      <template v-for="b in blocks" :key="b.k">
        <div v-if="b.kind === 'user'" class="ubub" :class="{ pending: (b.m as any).pending }">{{ (b.m as any).text }}</div>
        <div v-else-if="b.kind === 'note'" class="cv-note" :class="(b.m as any).tone">
          <Icon :name="(b.m as any).tone === 'bad' ? 'warn' : (b.m as any).tone === 'stop' ? 'stop' : 'eye'" /><span>{{ (b.m as any).text }}</span>
        </div>
        <div v-else-if="b.kind === 'turn'" class="turn" :class="{ live: b.live }">
          <template v-for="s in b.segs" :key="s.k">
            <div v-if="s.kind === 'think'" class="th run">Thinking</div>
            <div v-else-if="s.kind === 'text'" class="md" :class="{ typing: b.live && !s.part.done }" v-html="md(s.part.text)" />
            <div v-else-if="s.kind === 'tools'" class="tgrp" :class="{ open: isOpen(s.k, b.live), run: !!runningTool(s.tools) }">
              <button type="button" class="tl-h" @click="toggle(s.k, b.live)">
                <template v-if="runningTool(s.tools)">
                  <span class="tl-ic run"><Icon name="spin" /></span><span class="tl-t shim">{{ toolLine(runningTool(s.tools)!) }}</span>
                </template>
                <template v-else>
                  <span class="tl-ic" :class="{ bad: s.tools.some((t) => t.status === 'err') }"><Icon :name="s.tools.some((t) => t.status === 'err') ? 'warn' : 'check'" /></span>
                  <span class="tl-t">{{ groupLabel(s.tools) }}<span class="tl-last"> · {{ toolLine(s.tools[s.tools.length - 1]) }}</span></span>
                </template>
                <span class="chev"><Icon name="chev" /></span>
              </button>
              <div v-if="isOpen(s.k, b.live)" class="tl-body">
                <div v-for="t in s.tools" :key="t.id" class="tl-row" :class="t.status">
                  <span class="sic"><Icon :name="t.status === 'run' || t.status === 'input' ? 'spin' : t.status === 'err' ? 'x' : describe(t).icon" /></span>
                  <span class="t">{{ t.status === 'run' || t.status === 'input' ? describe(t).verb : past(describe(t).verb) }} <code v-if="describe(t).detail">{{ describe(t).detail }}</code></span>
                  <span v-if="t.status === 'err'" class="why">{{ t.output.slice(0, 160) }}</span>
                </div>
              </div>
            </div>
          </template>
        </div>
      </template>
      <div v-if="working" class="working"><span class="dots"><i /><i /><i /></span><span class="th run">{{ working }}</span></div>

      <ApprovalCard v-for="a in props.chat?.asks ?? []" :key="a.id" :ask="a" />
    </div>
    <div v-if="chat.error" class="cv-err" @click="chat.error = ''">{{ chat.error }}</div>
    <Composer
      v-model="draft"
      :busy="!!props.chat?.busy"
      :sending="chat.sending"
      :model="model"
      :disabled="!chat.online"
      @send="submit"
      @stop="props.chat && stop(props.chat.id)"
      @model="setModel"
    />
  </main>
</template>