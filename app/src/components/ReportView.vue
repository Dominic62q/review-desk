<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import type { Checked, Report } from '../types';
import { fmtT, modelName } from '../format';
import { say } from '../ui';

const props = defineProps<{ report: Report }>();
const emit = defineEmits<{ askFinding: [finding: Checked, mode: 'ask' | 'fix'] }>();
const order = { high: 0, medium: 1, low: 2 };
const confirmed = computed(() => [...props.report.confirmed].sort((a, b) => order[a.severity] - order[b.severity]));
const sevCounts = computed(() => {
  const c = { high: 0, medium: 0, low: 0 };
  for (const f of confirmed.value) c[f.severity]++;
  return (['high', 'medium', 'low'] as const).filter((k) => c[k] > 0).map((k) => ({ key: k, n: c[k] }));
});
const showDropped = ref(false);
const sevLabel = (s: Checked['severity']) => ({ high: 'High', medium: 'Medium', low: 'Low' })[s];

const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');
const ghLineUrl = (file: string, line: number) =>
  `https://github.com/${props.report.repo}/blob/${props.report.pr.headRefOid}/${encodePath(file)}#L${line}`;

type CodeLine = { num: string; hit: boolean; code: string };
function parseSnippet(raw?: string): CodeLine[] {
  if (!raw?.trim()) return [];
  const rows = raw.split('\n').map((line) => {
    const m = line.match(/^\s*(\d+)(\s*>|\s{2})\s?(.*)$/);
    const code = (m ? m[3] : line).replace(/\t/g, '  ');
    return { num: m ? m[1] : '', hit: m ? m[2].includes('>') : false, code };
  });
  // Strip shared leading indentation so deeply nested code stays visible without scrolling.
  const indents = rows.filter((r) => r.code.trim().length > 0).map((r) => r.code.match(/^ */)![0].length);
  const trim = indents.length ? Math.min(...indents) : 0;
  return trim ? rows.map((r) => ({ ...r, code: r.code.slice(trim) })) : rows;
}

type Part = { text: string; code: boolean };
function splitCode(text: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i), code: false });
    out.push({ text: m[1], code: true });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), code: false });
  return out;
}

const copiedId = ref<number | null>(null);
async function copyLoc(c: Checked) {
  const loc = `${c.file}:${c.line}`;
  try {
    await navigator.clipboard.writeText(loc);
    copiedId.value = c.id;
    say(`Copied ${loc}`);
    setTimeout(() => copiedId.value === c.id && (copiedId.value = null), 1400);
  } catch {
    say('Could not copy location');
  }
}
</script>

<template>
  <div class="rep">
    <div class="rep-h">
      <span class="a-ico" :class="confirmed.length ? 'warn' : 'ok'"><Icon :name="confirmed.length ? 'warn' : 'check'" /></span>
      <b v-if="confirmed.length">{{ confirmed.length }} confirmed {{ confirmed.length === 1 ? 'bug' : 'bugs' }}</b>
      <b v-else>No confirmed bugs</b>
      <div v-if="sevCounts.length" class="sev-tally">
        <span v-for="s in sevCounts" :key="s.key" class="sev sm" :class="s.key">{{ s.n }} {{ s.key }}</span>
      </div>
      <span class="rep-meta">· {{ report.dropped.length }} dropped · {{ fmtT(report.stats.seconds * 1000) }}</span>
    </div>
    <p class="sum">
      <template v-for="(p, k) in splitCode(report.summary)" :key="k"><code v-if="p.code" class="ic">{{ p.text }}</code><template v-else>{{ p.text }}</template></template>
    </p>
    <div class="finds">
      <article v-for="(c, i) in confirmed" :key="c.id" class="find" :class="c.severity" :style="{ animationDelay: Math.min(i, 4) * 35 + 'ms' }">
        <div class="fh">
          <span class="sev" :class="c.severity">{{ sevLabel(c.severity) }}</span>
          <b>{{ c.title }}</b>
          <a v-if="!c.snippet" class="loc mono" :href="ghLineUrl(c.file, c.line)" target="_blank" rel="noopener noreferrer" :title="`Open ${c.file}:${c.line} on GitHub`">
            <span>{{ c.file.split('/').pop() }}:{{ c.line }}</span>
            <Icon name="ext" />
          </a>
        </div>
        <p class="what">
          <template v-for="(p, k) in splitCode(c.what_goes_wrong)" :key="k"><code v-if="p.code" class="ic">{{ p.text }}</code><template v-else>{{ p.text }}</template></template>
        </p>
        <div v-if="c.snippet" class="codebox" :class="c.severity">
          <div class="codebar">
            <a class="codepath mono" :href="ghLineUrl(c.file, c.line)" target="_blank" rel="noopener noreferrer" :title="`Open ${c.file}:${c.line} on GitHub`">{{ c.file }}:{{ c.line }}</a>
            <button type="button" class="codeact" :title="copiedId === c.id ? 'Copied' : 'Copy file:line'" @click="copyLoc(c)">
              <Icon :name="copiedId === c.id ? 'check' : 'copy'" />
            </button>
            <a class="codeact" :href="ghLineUrl(c.file, c.line)" target="_blank" rel="noopener noreferrer" title="Open on GitHub">
              <Icon name="ext" />
            </a>
          </div>
          <div class="codelines" role="region" :aria-label="`Code around ${c.file}:${c.line}`">
            <div v-for="(ln, idx) in parseSnippet(c.snippet)" :key="idx" class="cl" :class="{ hit: ln.hit }">
              <span class="cn">{{ ln.num }}</span>
              <span class="cc">{{ ln.code || ' ' }}</span>
            </div>
          </div>
        </div>
        <div class="fixbox">
          <em>Fix</em>
          <span><template v-for="(p, k) in splitCode(c.fix)" :key="k"><code v-if="p.code" class="ic">{{ p.text }}</code><template v-else>{{ p.text }}</template></template></span>
        </div>
        <p class="verif">
          <em>Verifier:</em>
          {{ ' ' }}<template v-for="(p, k) in splitCode(c.reason)" :key="k"><code v-if="p.code" class="ic">{{ p.text }}</code><template v-else>{{ p.text }}</template></template>
        </p>
        <div class="by">
          <span v-if="c.also?.length" class="also">
            Also at
            <template v-for="(a, j) in c.also" :key="a.file + a.line">
              <template v-if="j > 0"> · </template>
              <a class="mono" :href="ghLineUrl(a.file, a.line)" target="_blank" rel="noopener noreferrer" :title="`Open ${a.file}:${a.line} on GitHub`">{{ a.file }}:{{ a.line }}</a>
            </template>
          </span>
          <span class="lenses">Found by {{ c.lenses.join(', ') }}</span>
          <div class="f-acts">
            <button type="button" class="f-act" title="Ask the PR agent about this finding" @click="emit('askFinding', c, 'ask')"><Icon name="chat" />Ask</button>
            <button type="button" class="f-act" title="Ask the PR agent to fix this on a new branch" @click="emit('askFinding', c, 'fix')"><Icon name="edit" />Fix</button>
          </div>
        </div>
      </article>
    </div>
    <div v-if="report.unverified.length" class="failbox">{{ report.unverified.length }} {{ report.unverified.length === 1 ? 'finding was' : 'findings were' }} not verified (the verifier failed). They are in the Markdown report.</div>
    <div v-if="report.failedAgents.length" class="failbox">Some agents failed: {{ report.failedAgents.map((f) => f.title).join(', ') }}.</div>
    <div v-if="report.dropped.length" class="dropped" :class="{ open: showDropped }">
      <button type="button" @click="showDropped = !showDropped"><Icon name="chev" />{{ showDropped ? 'Hide' : 'Show' }} the {{ report.dropped.length }} dropped {{ report.dropped.length === 1 ? 'finding' : 'findings' }}</button>
      <ul v-if="showDropped">
        <li v-for="c in report.dropped" :key="c.id"><b>{{ c.title }}</b>{{ c.reason }}</li>
      </ul>
    </div>
    <div class="dropped" style="color: var(--dim); font-size: 11.5px">Reviewers: {{ [...new Set(report.reviewers.map((r) => modelName(r.model)))].join(', ') }} · verifier {{ modelName(report.verifierModel) }} · {{ report.stats.agents }} agents · {{ report.stats.toolCalls }} tool calls · commit {{ report.pr.headRefOid.slice(0, 7) }}</div>
  </div>
</template>
