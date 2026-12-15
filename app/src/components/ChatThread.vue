<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import Icon from './Icon.vue';
import Composer from './Composer.vue';
import ApprovalCard from './ApprovalCard.vue';
import { chat, deleteChat, send, setModel, stop, type Chat, type Msg, type Part, type Tool } from '../chat';
import { describe, past } from '../steps';
import { md } from '../md';
import { ago, modelName } from '../format';
import { state } from '../store';
import { say } from '../ui';

export type FindingChip = { label: string; context: string; draft?: string };

const props = defineProps<{
  chat?: Chat;
  panelOpen?: boolean;
  panelActive?: boolean;
  embedded?: boolean;
  prKey?: string;
  prLabel?: string;
  prContext?: string;
  prHistory?: Chat[];
  suggestedPrompts?: string[];
  findingChip?: FindingChip | null;
}>();
const emit = defineEmits<{ togglePanel: []; close: []; newThread: []; selectThread: [id: string]; clearChip: [] }>();
const draft = ref('');
const composerRef = ref<InstanceType<typeof Composer> | null>(null);
const histOpen = ref(false);
const histEl = ref<HTMLElement | null>(null);
const confirmingDel = ref('');

function onHistOutside(e: PointerEvent) {
  if (histOpen.value && histEl.value && !histEl.value.contains(e.target as Node)) histOpen.value = false;
}
function onHistEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && histOpen.value) {
    histOpen.value = false;
    e.stopPropagation();
  }
}
function delHist(id: string) {
  if (confirmingDel.value === id) {
    confirmingDel.value = '';
    void deleteChat(id);
    return;
  }
  confirmingDel.value = id;
  setTimeout(() => confirmingDel.value === id && (confirmingDel.value = ''), 3000);
}
function pickHist(id: string) {
  histOpen.value = false;
  emit('selectThread', id);
}

function focusComposer() {
  void nextTick(() => composerRef.value?.focus());
}
defineExpose({ focusComposer });

watch(
  () => props.findingChip,
  (chip) => {
    if (!chip) return;
    if (chip.draft) draft.value = chip.draft;
    focusComposer();
  },
);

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
        if (!p.done) turn.segs.push({ k: m.id + p.k, kind: 'think', part: p });
      } else if (p.text.trim() || !p.done) turn.segs.push({ k: m.id + p.k, kind: 'text', part: p });
    }
  }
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

// Parse optional leading [Context: ...] header on user bubbles so PR context stays neat even after reload.
function parseUserText(raw: string): { ctx: string; body: string } {
  const m = raw.match(/^\[Context:\s*([^\]]+)\]\s*\n+([\s\S]*)$/);
  if (!m) return { ctx: '', body: raw };
  return { ctx: m[1].trim(), body: m[2].trim() };
}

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

const scroller = ref<HTMLElement | null>(null);
const pinned = ref(true);
const onScroll = () => {
  const el = scroller.value;
  if (el) pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
};
function jumpBottom() {
  pinned.value = true;
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: 'smooth' });
}

function enhanceCodeBlocks() {
  const root = scroller.value;
  if (!root) return;
  for (const pre of root.querySelectorAll<HTMLElement>('.md pre')) {
    if (pre.dataset.copyReady) continue;
    pre.dataset.copyReady = '1';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pre-copy';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
      try {
        await navigator.clipboard.writeText(code.trimEnd());
        btn.textContent = 'Copied';
        btn.classList.add('ok');
        say('Code copied');
        setTimeout(() => {
          btn.textContent = 'Copy';
          btn.classList.remove('ok');
        }, 1400);
      } catch {
        say('Could not copy code');
      }
    });
    pre.appendChild(btn);
  }
}

const growth = computed(() => {
  const c = props.chat;
  if (!c) return '';
  const m = c.msgs[c.msgs.length - 1];
  const tail = m?.role === 'assistant' ? m.parts.map((p) => (p.kind === 'tool' ? p.tool.status : p.text.length)).join(',') : '';
  return `${c.id}:${c.msgs.length}:${tail}:${c.asks.length}:${c.busy}`;
});
let frame = 0;
watch(growth, async () => {
  await nextTick();
  enhanceCodeBlocks();
  if (!pinned.value || frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
  });
});
watch(
  () => props.chat?.id,
  async () => {
    pinned.value = true;
    await nextTick();
    enhanceCodeBlocks();
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
  },
);
watch(
  () => state.screen,
  (s) => !props.embedded && s === 'chat' && focusComposer(),
);
onMounted(() => {
  enhanceCodeBlocks();
  if (!props.embedded && state.screen === 'chat') focusComposer();
  document.addEventListener('pointerdown', onHistOutside);
  window.addEventListener('keydown', onHistEsc);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onHistOutside);
  window.removeEventListener('keydown', onHistEsc);
});

const SUGGEST = computed(() => {
  if (props.suggestedPrompts?.length) return props.suggestedPrompts;
  const repo = state.repo || 'my main project';
  return [`What needs review in ${repo}?`, `Review the newest open PR in ${repo}`, 'Which reviews ran today, and what did they find?', 'Show my pinned models'];
});
function pickSuggestion(s: string) {
  draft.value = s;
  focusComposer();
}
const model = computed(() => props.chat?.model || chat.draftModel);
async function submit(text: string) {
  const clean = text.trim();
  if (!clean) return;
  let payload = clean;
  const ctxParts: string[] = [];
  if (props.embedded && props.prContext && (!props.chat || !props.chat.msgs.length)) ctxParts.push(props.prContext);
  if (props.findingChip) ctxParts.push(props.findingChip.context);
  if (ctxParts.length) payload = `[Context: ${ctxParts.join(' · ')}]\n\n${clean}`;
  draft.value = '';
  pinned.value = true;
  const ok = await send(payload, props.prKey ? { prKey: props.prKey } : undefined);
  if (ok && props.findingChip) emit('clearChip');
  if (!ok && !draft.value) draft.value = clean;
}
function pickModel(key: string) {
  void setModel(key, props.prKey ? props.chat?.id : undefined);
}
</script>

<template>
  <main class="cv-chat" :class="{ embedded }">
    <div v-if="embedded" class="chat-h emb-h">
      <Icon name="chat" />
      <b>PR Agent</b>
      <span v-if="prLabel" class="emb-tag mono">{{ prLabel }}</span>
      <div class="emb-acts">
        <div v-if="prHistory?.length" ref="histEl" class="hist-wrap">
          <button type="button" class="panel-toggle hist-btn" :class="{ on: histOpen }" :title="`Chat history for ${prLabel} (${prHistory.length})`" @click="histOpen = !histOpen">
            <Icon name="history" /><span v-if="prHistory.length > 1" class="hist-n">{{ prHistory.length }}</span>
          </button>
          <Transition name="popin">
            <div v-if="histOpen" class="hist-pop">
              <div class="mh">History for {{ prLabel }}</div>
              <div class="hist-list">
                <div v-for="h in prHistory" :key="h.id" class="hist-row" :class="{ on: h.id === props.chat?.id, confirming: confirmingDel === h.id }" @click="pickHist(h.id)">
                  <div class="hist-tt">
                    <b>{{ h.title || 'New chat' }}</b>
                    <span>{{ h.model ? modelName(h.model) : 'Desk agent' }} · {{ ago(h.updated) }}</span>
                  </div>
                  <Icon v-if="h.id === props.chat?.id && confirmingDel !== h.id" name="check" class="hist-ck" />
                  <button type="button" class="del" :class="{ sure: confirmingDel === h.id }" :title="confirmingDel === h.id ? 'Click again to delete' : 'Delete thread'" @click.stop="delHist(h.id)">
                    <span v-if="confirmingDel === h.id">Delete?</span><Icon v-else name="trash" />
                  </button>
                </div>
              </div>
            </div>
          </Transition>
        </div>
        <button v-if="props.chat" type="button" class="panel-toggle" title="Start a new thread for this PR" @click="(histOpen = false), emit('newThread')"><Icon name="compose" /></button>
        <button type="button" class="panel-toggle" title="Close agent (⌘L)" @click="emit('close')"><Icon name="x" /></button>
      </div>
    </div>
    <div v-else class="chat-h">
      <span>Desk agent</span><span>/</span><b>{{ chat.current ? props.chat?.title || 'New chat' : 'New chat' }}</b>
      <button type="button" class="panel-toggle" :class="{ on: panelOpen }" :title="panelOpen ? 'Hide inspector' : 'Show inspector'" @click="emit('togglePanel')">
        <Icon name="panel" />
        <i v-if="!panelOpen && panelActive" class="pt-dot" />
      </button>
    </div>
    <div ref="scroller" class="chat-b" @scroll.passive="onScroll">
      <div class="chat-in">
        <div v-if="!props.chat" class="cv-hello" :class="{ compact: embedded }">
          <div class="big"><Icon name="chat" /></div>
          <b>{{ embedded ? `Ask about ${prLabel || 'this PR'}` : 'What should we look at?' }}</b>
          <p>{{ embedded ? 'Explain a finding, double-check a dropped alarm, or spin up an isolated fix branch.' : 'Ask about pull requests, start a review, or read a report. Changes and commands always ask you first.' }}</p>
          <div class="sugs" :class="{ one: embedded }">
            <button v-for="s in SUGGEST" :key="s" type="button" @click="pickSuggestion(s)"><span>{{ s }}</span></button>
          </div>
        </div>
        <div v-else-if="props.chat.loading && !props.chat.loaded" class="cv-loading"><div class="skel" style="height: 40px; width: 55%; margin-left: auto" /><div class="skel" style="height: 72px" /></div>
        <div v-else-if="props.chat.error" class="failbox">Could not load this chat: {{ props.chat.error }}</div>

        <template v-for="b in blocks" :key="b.k">
          <div v-if="b.kind === 'user'" class="ubub" :class="{ pending: (b.m as any).pending }">
            <div v-if="parseUserText((b.m as any).text).ctx" class="ctx-tag">{{ parseUserText((b.m as any).text).ctx }}</div>
            <div>{{ parseUserText((b.m as any).text).body }}</div>
          </div>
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
    </div>
    <Transition name="popin">
      <button v-if="!pinned && blocks.length" type="button" class="jump" @click="jumpBottom"><Icon name="down" />Jump to latest</button>
    </Transition>
    <div v-if="chat.error" class="cv-err" @click="chat.error = ''">{{ chat.error }}</div>
    <div class="comp-wrap">
      <div v-if="findingChip" class="fchip">
        <Icon name="file" />
        <span class="mono">{{ findingChip.label }}</span>
        <button type="button" title="Remove context" @click="emit('clearChip')"><Icon name="x" /></button>
      </div>
      <Composer
        ref="composerRef"
        v-model="draft"
        :busy="!!props.chat?.busy"
        :sending="chat.sending"
        :model="model"
        :disabled="!chat.online"
        @send="submit"
        @stop="props.chat && stop(props.chat.id)"
        @model="pickModel"
      />
    </div>
  </main>
</template>
