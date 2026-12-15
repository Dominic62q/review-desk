<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { api } from '../api';
import { state, upsertReview } from '../store';
import { ago } from '../format';
import { say } from '../ui';
import type { Checked, Report, ReviewRow } from '../types';

// Phase 4: confirm what gets posted to GitHub. One review of type "Comment": it never approves or requests changes.
type Plan = { commit: string; body: string; inline: { id: number; path: string; line: number }[]; inBody: number[]; note: string };
const props = defineProps<{ review: ReviewRow; repo: string; pr: number }>();
const emit = defineEmits<{ close: [] }>();

const report = ref<Report | null>(null);
const picked = ref<number[]>([]);
const plan = ref<Plan | null>(null);
const loading = ref(true);
const posting = ref(false);
const error = ref('');
const again = ref(false);
const sevLabel = (s: Checked['severity']) => ({ high: 'High', medium: 'Medium', low: 'Low' })[s];
const order = { high: 0, medium: 1, low: 2 };
const findings = computed(() => [...(report.value?.confirmed ?? [])].sort((a, b) => order[a.severity] - order[b.severity] || a.id - b.id));
const place = (id: number) => (plan.value?.inline.some((c) => c.id === id) ? 'line' : plan.value?.inBody.includes(id) ? 'summary' : '');
const posted = computed(() => !!props.review.postedUrl && !again.value);
const n = computed(() => picked.value.length);

let seq = 0;
async function preview() {
  const k = ++seq;
  if (!picked.value.length) return void (plan.value = null);
  loading.value = true;
  error.value = '';
  try {
    const p = await api<Plan>(`/reviews/${props.review.id}/post-preview?ids=${picked.value.join(',')}`);
    if (k === seq) plan.value = p;
  } catch (e: any) {
    if (k === seq) error.value = e.message;
  } finally {
    if (k === seq) loading.value = false;
  }
}
onMounted(async () => {
  try {
    report.value = await api<Report>(`/reviews/${props.review.id}/report`);
    picked.value = findings.value.map((c) => c.id);
  } catch (e: any) {
    error.value = e.message;
    loading.value = false;
  }
});
watch(picked, preview, { deep: true });
const toggle = (id: number) => (picked.value = picked.value.includes(id) ? picked.value.filter((x) => x !== id) : [...picked.value, id]);

async function post() {
  if (!n.value || posting.value) return;
  posting.value = true;
  error.value = '';
  try {
    const out = await api<{ url: string; inline: number; review: ReviewRow }>(`/reviews/${props.review.id}/post`, { json: { ids: picked.value, again: again.value } });
    upsertReview(out.review);
    again.value = false;
    say(`Posted to GitHub: ${n.value} ${n.value === 1 ? 'finding' : 'findings'}`);
  } catch (e: any) {
    error.value = e.message;
  } finally {
    posting.value = false;
  }
}
</script>

<template>
  <div class="post">
    <div class="post-h">
      <b>Post to GitHub</b>
      <p>One review on {{ repo }}#{{ pr }} as <span class="mono">{{ state.me || 'you' }}</span>. Comments only: it never approves or requests changes.</p>
    </div>

    <div v-if="posted" class="post-done">
      <i><Icon name="check" /></i>
      <span>Posted {{ ago(review.postedAt!) }}.</span>
      <a :href="review.postedUrl!" target="_blank" rel="noopener noreferrer">View on GitHub<Icon name="ext" /></a>
      <button type="button" class="link" @click="again = true">Post again</button>
    </div>

    <template v-else>
      <div v-if="plan?.note" class="post-note">{{ plan.note }}</div>
      <div class="post-list">
        <button v-for="c in findings" :key="c.id" type="button" class="pf" :class="{ off: !picked.includes(c.id) }" @click="toggle(c.id)">
          <span class="box"><Icon v-if="picked.includes(c.id)" name="check" /></span>
          <span class="sev" :class="c.severity">{{ sevLabel(c.severity) }}</span>
          <span class="pt">{{ c.title }}<small class="mono">{{ c.file }}:{{ c.line }}</small></span>
          <span v-if="picked.includes(c.id) && place(c.id)" class="where">{{ place(c.id) === 'line' ? 'On the line' : 'In the summary' }}</span>
        </button>
      </div>
      <div v-if="plan" class="post-prev">
        <label>Summary comment</label>
        <div class="txt">{{ plan.body }}</div>
      </div>
      <span v-if="error" class="post-err">{{ error }}</span>
      <div class="post-acts">
        <button class="btn ghost" type="button" @click="emit('close')">Cancel</button>
        <button class="btn" type="button" :disabled="!n || loading || posting || !plan" @click="post">
          {{ posting ? 'Posting…' : `Post ${n} ${n === 1 ? 'comment' : 'comments'}` }}
        </button>
      </div>
    </template>
    <button v-if="posted" class="btn ghost" type="button" style="align-self: flex-start" @click="emit('close')">Back to the report</button>
  </div>
</template>