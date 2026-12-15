<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import type { Checked, Report } from '../types';
import { fmtT, modelName } from '../format';

const props = defineProps<{ report: Report }>();
const order = { high: 0, medium: 1, low: 2 };
const confirmed = computed(() => [...props.report.confirmed].sort((a, b) => order[a.severity] - order[b.severity]));
const words = computed(() => props.report.summary.split(/\s+/).filter(Boolean));
const showDropped = ref(false);
const sevLabel = (s: Checked['severity']) => ({ high: 'High', medium: 'Medium', low: 'Low' })[s];
</script>

<template>
  <div class="rep">
    <div class="rep-h">
      <span class="a-ico" :class="confirmed.length ? 'ok' : 'ok'"><Icon name="check" /></span>
      <b v-if="confirmed.length">{{ confirmed.length }} confirmed {{ confirmed.length === 1 ? 'bug' : 'bugs' }}</b>
      <b v-else>No confirmed bugs</b>
      <span>· {{ report.dropped.length }} dropped as false {{ report.dropped.length === 1 ? 'alarm' : 'alarms' }} · {{ fmtT(report.stats.seconds * 1000) }}</span>
    </div>
    <p class="sum"><template v-for="(w, i) in words" :key="i"><span class="w" :style="{ animationDelay: Math.min(i, 60) * 18 + 'ms' }">{{ w }}</span>{{ ' ' }}</template></p>
    <div class="finds">
      <div v-for="(c, i) in confirmed" :key="c.id" class="find" :style="{ animationDelay: 250 + i * 90 + 'ms' }">
        <div class="fh"><span class="sev" :class="c.severity">{{ sevLabel(c.severity) }}</span><b>{{ c.title }}</b><span class="loc mono" :title="`${c.file}:${c.line}`">{{ c.file.split('/').pop() }}:{{ c.line }}</span></div>
        <p>{{ c.what_goes_wrong }}</p>
        <p><em>Fix:</em> {{ c.fix }}</p>
        <p><em>Verifier:</em> {{ c.reason }}</p>
        <div class="by"><span class="mono">{{ c.file }}:{{ c.line }}<template v-for="a in c.also ?? []" :key="a.file + a.line"> · {{ a.file }}:{{ a.line }}</template></span><span>Found by {{ c.lenses.join(', ') }}</span></div>
      </div>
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