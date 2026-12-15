<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AgentRow from './AgentRow.vue';
import ReportView from './ReportView.vue';
import Icon from './Icon.vue';
import type { Agent, Run } from '../run';
import type { Checked } from '../types';

const props = defineProps<{ run: Run; pr: number; now: number; scroller: HTMLElement | null }>();
const emit = defineEmits<{ askFinding: [finding: Checked, mode: 'ask' | 'fix'] }>();
const logOpen = ref(false);
watch(() => props.run.id, () => (logOpen.value = false));
const showLog = computed(() => !props.run.report || logOpen.value);
const byRole = (role: string) => computed(() => props.run.agents.filter((a) => a.role === role));
const coordinators = byRole('coordinator');
const reviewers = byRole('reviewer');
const verifiers = byRole('verifier');
const verifying = computed(() => verifiers.value.some((a) => a.state === 'run'));
const working = computed(() => reviewers.value.filter((a) => a.state === 'run').length);
// Distinct bugs: a confirmed finding the verifier marked as the same bug as an earlier one isn't counted again.
const kept = computed(() => props.run.cands.filter((c) => c.status === 'confirmed' && !c.sameAs).length);
const droppedN = computed(() => props.run.cands.filter((c) => c.status === 'dropped').length);

function result(a: Agent): { text: string; tone: '' | 'warn' | 'bad' | 'idle' } {
  if (a.state === 'failed') return { text: a.note ? `Failed: ${a.note}` : 'Failed', tone: 'bad' };
  if (a.state === 'stopped') return { text: 'Stopped', tone: 'idle' };
  if (a.role === 'reviewer') {
    const n = props.run.cands.filter((c) => c.lenses.includes(a.title)).length;
    const pre = props.run.stages.verify || props.run.cands.length;
    if (!pre) return { text: 'Done', tone: '' };
    return n ? { text: `${n} possible ${n === 1 ? 'bug' : 'bugs'}`, tone: 'warn' } : { text: 'Nothing found', tone: '' };
  }
  if (a.role === 'verifier') return { text: `${kept.value} confirmed, ${droppedN.value} dropped`, tone: '' };
  return { text: a.note || 'Mapped the change', tone: '' };
}

// Follow the newest activity, unless the user has scrolled up to read.
let pinned = true;
watch(
  () => props.scroller,
  (el) => el?.addEventListener('scroll', () => (pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 80), { passive: true }),
  { immediate: true },
);
let frame = 0;
watch(
  () => [props.run.agents.length, props.run.tools, props.run.cands.length, props.run.report, props.run.status],
  async () => {
    if (!props.run.live || !pinned || frame) return;
    await nextTick();
    frame = requestAnimationFrame(() => {
      frame = 0;
      props.scroller?.scrollTo({ top: props.scroller.scrollHeight, behavior: 'smooth' });
    });
  },
);
const candClass = (s: string) => (s === 'confirmed' ? 'keep' : s === 'dropped' ? 'drop' : verifying.value ? 'chk' : '');
</script>

<template>
  <div :class="{ animate: run.live }">
    <button v-if="run.report" type="button" class="log-bar" :class="{ open: logOpen }" @click="logOpen = !logOpen">
      <Icon name="chev" />
      <b>Review log</b>
      <span>{{ reviewers.length }} {{ reviewers.length === 1 ? 'reviewer' : 'reviewers' }} · {{ run.report.stats.toolCalls }} tool calls · {{ run.report.dropped.length }} dropped</span>
      <em>{{ logOpen ? 'Hide' : 'Show steps' }}</em>
    </button>

    <template v-if="showLog">
      <div class="task"><i /><span>Review #{{ pr }} for bugs, starting from the diff</span></div>

      <div v-if="run.status === 'queued'" class="block rise"><div class="blk-h">Waiting</div><div class="step done" style="padding-left: 0">Two reviews are already running. This one starts when one of them finishes.</div></div>

      <div v-if="coordinators.length" class="block rise">
        <div class="blk-h">Coordinator</div>
        <AgentRow v-for="a in coordinators" :key="a.id" :agent="a" :now="now" :live="run.live" :result="result(a)" />
      </div>

      <div v-if="reviewers.length" class="block rise">
        <div class="blk-h">Reviewers<em v-if="working">{{ working }} working</em></div>
        <div class="kids" style="margin-left: 0">
          <div v-for="a in reviewers" :key="a.id" class="kid"><AgentRow :agent="a" :now="now" :live="run.live" :result="result(a)" /></div>
        </div>
      </div>

      <div v-if="verifiers.length || run.cands.length" class="block rise" style="margin-bottom: 18px">
        <div class="blk-h">Verifier<em v-if="run.cands.length">{{ kept }} of {{ run.cands.length }} confirmed</em></div>
        <AgentRow v-for="a in verifiers" :key="a.id" :agent="a" :now="now" :live="run.live" :result="result(a)" />
        <div class="cands">
          <div v-for="c in run.cands" :key="c.id" class="cand" :class="candClass(c.status)">
            <span v-if="c.status === 'confirmed'" class="ci ok"><Icon name="check" /></span>
            <span v-else-if="c.status === 'dropped'" class="ci no"><Icon name="x" /></span>
            <span v-else-if="verifying" class="ci"><Icon name="spin" /></span>
            <span v-else class="ci idle"><Icon name="ring" /></span>
            <div class="cb">
              <b>{{ c.title }}</b>
              <small><span class="t mono">{{ c.status === 'waiting' && verifying ? 'Reopening ' : '' }}{{ c.file }}:{{ c.line }}</span><span>· from {{ c.lenses.join(', ') }}</span></small>
              <div v-if="c.sameAs" class="why same">Same bug as #{{ c.sameAs }}, merged</div>
              <div v-if="c.reason && c.status !== 'waiting'" class="why">{{ c.reason }}</div>
            </div>
          </div>
        </div>
        <div v-if="run.prechecks.length" class="precheck">{{ run.prechecks.length }} more {{ run.prechecks.length === 1 ? 'finding was' : 'findings were' }} dropped before verifying: {{ run.prechecks.length === 1 ? 'it pointed' : 'they pointed' }} at a file or line that doesn't exist.</div>
      </div>
    </template>

    <ReportView v-if="run.report" :report="run.report" @ask-finding="(f, m) => emit('askFinding', f, m)" />
    <div v-else-if="run.status === 'done'" class="rep"><div class="rep-h"><span class="a-ico"><Icon name="spin" /></span><b>Loading the report</b></div></div>
    <div v-else-if="run.status === 'failed'" class="failbox">The review failed: {{ run.error ?? 'unknown error' }}</div>
    <div v-else-if="run.status === 'stopped'" class="clean" style="background: var(--well-2); border-color: var(--line); color: var(--mut)"><span class="a-ico idle"><Icon name="stop" /></span><div><b>Stopped</b><small>The agents were stopped and cleaned up. Nothing was reported.</small></div></div>
    <div v-else-if="run.status === 'interrupted'" class="failbox">This review was cut short because the review service restarted. Start it again to get a report.</div>
  </div>
</template>