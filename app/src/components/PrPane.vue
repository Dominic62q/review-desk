<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import Icon from './Icon.vue';
import RunTree from './RunTree.vue';
import StartPanel from './StartPanel.vue';
import PostPanel from './PostPanel.vue';
import ChatThread, { type FindingChip } from './ChatThread.vue';
import Resizer from './Resizer.vue';
import { api } from '../api';
import { ensurePrChat, prChat, prChats, resetPrChat, selectPrChat } from '../chat';
import { isFinal, markdownFor, openRun, type Run } from '../run';
import { bestReview, isOutdated, reviewsFor, setAgentOpen, state, upsertReview } from '../store';
import { ago, clock, colorFor, fmtT, initials } from '../format';
import { say, useNow } from '../ui';
import type { Checked, PRSummary, ReviewOptions, ReviewRow } from '../types';

const props = defineProps<{ pr: PRSummary; repo: string; active: boolean; listHidden?: boolean }>();
const emit = defineEmits<{ showList: [] }>();

const prKey = computed(() => `${props.repo}#${props.pr.number}`);
const agentChat = computed(() => prChat(prKey.value));
const agentHistory = computed(() => prChats(prKey.value));
const agentNeeds = computed(() => !!agentChat.value && (agentChat.value.busy || agentChat.value.asks.length > 0));
const agentRef = ref<InstanceType<typeof ChatThread> | null>(null);
const findingChip = ref<FindingChip | null>(null);
watch(
  () => [props.active, state.agentOpen, prKey.value] as const,
  ([act, open, key]) => {
    if (act && open) {
      ensurePrChat(key);
      agentRef.value?.focusComposer();
    }
  },
  { immediate: true },
);
const prContext = computed(() => `${props.repo}#${props.pr.number} (${props.pr.headRefName} → ${props.pr.baseRefName})${row.value ? ` · review ${row.value.id}` : ''}`);
const agentSuggestions = computed(() =>
  run.value?.status === 'done'
    ? ['Summarise the confirmed bugs', 'Which finding is highest risk?', 'Check if any dropped findings are real', 'Draft a concise PR review comment']
    : [`What does PR #${props.pr.number} change?`, `Start a review on ${props.repo}#${props.pr.number}`, 'Which files carry the highest risk here?', 'Check callers of the changed functions'],
);
function onAskFinding(f: Checked, mode: 'ask' | 'fix') {
  const base = f.file.split('/').pop() ?? f.file;
  findingChip.value = {
    label: `${base}:${f.line}`,
    context: `${f.file}:${f.line} — ${f.title}`,
    draft: mode === 'fix' ? `Fix the bug at ${f.file}:${f.line} on a new fix branch and explain what you changed.` : '',
  };
  setAgentOpen(true);
  agentRef.value?.focusComposer();
}
function onNewAgentThread() {
  resetPrChat(prKey.value);
  agentRef.value?.focusComposer();
}
const now = useNow();
const reviews = computed(() => reviewsFor(props.pr.number));
const chosen = ref<string>('');
const newReview = ref(false);
const runId = computed(() => chosen.value || bestReview(reviews.value)?.id || '');
// Follow a new review on this PR when it appears.
watch(
  () => reviews.value[0]?.id,
  (id, old) => {
    if (id && old && id !== old) chosen.value = '';
  },
);
const run = shallowRef<Run | null>(null);
watch(runId, (id) => (run.value = id ? openRun(id) : null), { immediate: true });
const showStart = computed(() => newReview.value || !run.value);
const postOpen = ref(false);
watch(runId, () => (postOpen.value = false));
const row = computed(() => reviews.value.find((x) => x.id === runId.value));
// The review on screen checked older code than the PR has now.
const stale = computed(() => {
  const r = reviews.value.find((x) => x.id === runId.value);
  return !showStart.value && !!r && isOutdated(props.pr, r);
});
const scroller = ref<HTMLElement | null>(null);

const running = computed(() => !!run.value && !isFinal(run.value.status));
const STAGES = [
  ['read', 'Read the branch'],
  ['review', 'Reviewers'],
  ['verify', 'Verify'],
  ['report', 'Report'],
] as const;
const stageLabel = (k: string, t: string) => {
  const r = run.value;
  if (!r) return t;
  if (k === 'review') {
    const n = r.plan?.reviewers.length ?? r.agents.filter((a) => a.role === 'reviewer').length;
    const w = r.agents.filter((a) => a.role === 'reviewer' && a.state === 'run').length;
    return `${n || ''} ${n === 1 ? 'reviewer' : n ? 'reviewers' : 'Reviewers'}${w && r.stages.review === 'run' ? ` · ${w} working` : ''}`.trim();
  }
  if (k === 'verify' && r.cands.length) return `Verify · ${r.cands.length}`;
  return t;
};
const metrics = computed(() => {
  const r = run.value;
  if (!r || showStart.value) return null;
  const t0 = r.t0;
  return {
    time: t0 ? fmtT((r.t1 ?? (isFinal(r.status) ? t0 : now.value)) - t0) : '—',
    agents: r.agents.length ? `${r.agents.filter((a) => a.state === 'run').length} / ${r.agents.length}` : '—',
    tools: r.tools || '—',
    finds: r.cands.length ? `${r.cands.filter((c) => c.status === 'confirmed').length} of ${r.cands.length}` : r.status === 'done' ? '0' : '—',
  };
});

const busy = ref(false);
const startError = ref('');
async function start(options: ReviewOptions) {
  busy.value = true;
  startError.value = '';
  try {
    const row = await api<ReviewRow>('/reviews', { json: { repo: props.repo, pr: props.pr.number, options } });
    upsertReview(row);
    chosen.value = '';
    newReview.value = false;
  } catch (e: any) {
    startError.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function stop() {
  if (!run.value) return;
  try {
    upsertReview(await api<ReviewRow>(`/reviews/${run.value.id}/stop`, { method: 'POST' }));
  } catch (e: any) {
    say(e.message);
  }
}
// The Markdown is fetched as soon as a finished review is shown, so Copy works inside the click
// (browsers refuse clipboard writes that happen after a slow request).
const markdown = ref<{ id: string; text: string } | null>(null);
watch(
  () => (run.value?.status === 'done' ? run.value.id : ''),
  async (id) => {
    if (!id || markdown.value?.id === id) return;
    const text = await markdownFor(id).catch(() => '');
    if (text && run.value?.id === id) markdown.value = { id, text };
  },
  { immediate: true },
);
function legacyCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {}
  ta.remove();
  return ok;
}
async function copy() {
  if (!run.value) return;
  const id = run.value.id;
  try {
    const text = markdown.value?.id === id ? markdown.value.text : await markdownFor(id);
    if (!text) throw new Error('the report is empty');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (!legacyCopy(text)) throw new Error('the browser blocked the clipboard');
    }
    say('Report copied as Markdown');
  } catch (e: any) {
    say(`Could not copy: ${e.message}`);
  }
}
const tone = (r: ReviewRow) => (r.status === 'running' || r.status === 'queued' ? 'run' : r.status === 'done' ? (r.confirmed ? 'bugs' : 'clean') : r.status === 'failed' ? 'bad' : '');
const label = (r: ReviewRow) =>
  r.status === 'done' ? `${r.confirmed ? `${r.confirmed} ${r.confirmed === 1 ? 'bug' : 'bugs'}` : 'Clean'}` : r.status === 'running' ? 'Running' : r.status === 'queued' ? 'Waiting' : r.status[0].toUpperCase() + r.status.slice(1);
const url = computed(() => `https://github.com/${props.repo}/pull/${props.pr.number}`);

function onKey(e: KeyboardEvent) {
  if (!props.active || state.screen !== 'prs') return;
  const el = e.target as HTMLElement | null;
  const editing = !!el && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  if (e.key === 'Escape' && !editing) {
    if (postOpen.value) { postOpen.value = false; e.preventDefault(); }
    else if (newReview.value && run.value) { newReview.value = false; e.preventDefault(); }
    return;
  }
  if (!editing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'n' && !showStart.value) {
    e.preventDefault();
    postOpen.value = false;
    newReview.value = true;
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="pane">
    <div class="pane-main">
      <div class="d-head">
        <div class="d-title">
          <button v-if="listHidden" type="button" class="prs-back" title="Show pull request list" @click="emit('showList')">← PRs</button>
          <span>#{{ pr.number }}</span>
          <b>{{ pr.title }}</b>
          <button type="button" class="ask-btn" :class="{ on: state.agentOpen }" title="Ask PR agent (⌘L)" @click="setAgentOpen(!state.agentOpen)">
            <Icon name="chat" /><span>Agent</span><i v-if="agentNeeds" class="adot" />
          </button>
          <a :href="url" target="_blank" rel="noopener noreferrer" title="Open on GitHub"><Icon name="ext" /></a>
        </div>
      <div class="d-meta">
        <span class="av" :style="{ background: colorFor(pr.author.login) }">{{ initials(pr.author.login) }}</span>{{ pr.author.login }}{{ pr.author.login.toLowerCase() === state.me.toLowerCase() ? ' (you)' : '' }} wants to merge
        <span class="br"><Icon name="branch" /><span class="bt">{{ pr.headRefName }}</span></span><span class="arrow">→</span><span class="br base"><Icon name="branch" />{{ pr.baseRefName }}</span>
        <span v-if="pr.isCrossRepository" class="tag fork">from a fork</span>
        <span class="sep" /><span class="diff"><span class="a">+{{ pr.additions }}</span><span class="d">−{{ pr.deletions }}</span></span><span>{{ pr.changedFiles }} files</span>
      </div>
      <div v-if="reviews.length" class="runs">
        <button v-for="r in reviews.slice(0, 6)" :key="r.id" type="button" :class="{ on: !newReview && r.id === runId }" :title="new Date(r.created).toLocaleString()" @click="(chosen = r.id), (newReview = false)">
          <i :class="tone(r)" />{{ label(r) }} · {{ ago(r.created) === 'just now' ? 'just now' : clock(r.created) }}
        </button>
        <button type="button" :class="{ on: newReview }" @click="newReview = true"><Icon name="plus" />New review</button>
      </div>
      <div v-if="stale" class="stale">
        <i class="stale-ic"><Icon name="refresh" /></i><span class="stale-t">New commits were pushed after this review, so it may not match the code now.</span>
        <button class="btn" type="button" @click="newReview = true">Review the new commits</button>
      </div>
    </div>
    <div v-if="!showStart && !postOpen && running" class="stages">
      <div v-for="[k, t] in STAGES" :key="k" class="stg" :data-s="run?.stages[k]"><div class="tr"><i /></div><span>{{ stageLabel(k, t) }}</span></div>
    </div>
    <div ref="scroller" class="d-scroll">
      <StartPanel v-if="showStart" :lines="pr.additions + pr.deletions" :files="pr.changedFiles" :again="!!run" :busy="busy" :error="startError" @start="start" @cancel="newReview = false" />
      <PostPanel v-else-if="postOpen && row" :review="row" :repo="repo" :pr="pr.number" @close="postOpen = false" />
        <RunTree v-else-if="run" :run="run" :pr="pr.number" :now="now" :scroller="scroller" @ask-finding="onAskFinding" />
      </div>
      <div v-if="metrics" class="d-foot">
        <div class="m"><span>Time</span><b>{{ metrics.time }}</b></div>
        <div class="m"><span>Agents</span><b>{{ metrics.agents }}</b></div>
        <div class="m"><span>Tool calls</span><b>{{ metrics.tools }}</b></div>
        <div class="m"><span>Findings</span><b>{{ metrics.finds }}</b></div>
        <div class="acts">
          <button v-if="running" class="btn ghost" type="button" @click="stop">Stop</button>
          <button class="btn ghost" type="button" :disabled="run?.status !== 'done'" @click="copy">Copy report</button>
          <button v-if="row?.postedUrl && !postOpen" class="btn ghost" type="button" @click="postOpen = true"><Icon name="check" />Posted</button>
          <button v-else class="btn" type="button" :disabled="run?.status !== 'done' || !row?.confirmed || postOpen" :title="row?.confirmed ? '' : 'Nothing confirmed to post'" @click="postOpen = true">Post to GitHub…</button>
        </div>
      </div>
    </div>
    <aside v-if="state.agentOpen" class="pr-agent">
      <Resizer name="pragent" label="Resize the PR agent" side="left" :min="320" :max="600" :initial="390" style="left: -4px" />
      <ChatThread
        ref="agentRef"
        embedded
        :chat="agentChat"
        :pr-key="prKey"
        :pr-label="`#${pr.number}`"
        :pr-context="prContext"
        :pr-history="agentHistory"
        :suggested-prompts="agentSuggestions"
        :finding-chip="findingChip"
        @close="setAgentOpen(false)"
        @new-thread="onNewAgentThread"
        @select-thread="(id) => selectPrChat(prKey, id)"
        @clear-chip="findingChip = null"
      />
    </aside>
  </div>
</template>