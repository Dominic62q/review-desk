<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { state } from '../store';
import { modelColor, modelName } from '../format';
import type { ReviewOptions } from '../types';

defineProps<{ again: boolean; busy: boolean; error: string }>();
const emit = defineEmits<{ start: [ReviewOptions]; cancel: [] }>();

const focuses = ref<string[]>(state.focuses.map((f) => f.key));
const custom = ref('');
const pinnedReviewers = computed(() => state.pinned);
const models = ref<string[]>([state.pinned.find((m) => !/#max$/.test(m)) ?? state.pinned[0]].filter(Boolean) as string[]);
const verifier = ref(state.pinned.find((m) => /#max$/.test(m)) ?? state.pinned[state.pinned.length - 1] ?? '');
watch(
  () => state.pinned,
  (p) => {
    models.value = models.value.filter((m) => p.includes(m));
    if (!models.value.length && p.length) models.value = [p.find((m) => !/#max$/.test(m)) ?? p[0]];
    if (!p.includes(verifier.value)) verifier.value = p.find((m) => /#max$/.test(m)) ?? p[p.length - 1] ?? '';
  },
);

const naturalCount = computed(() => Math.max(1, focuses.value.length + (custom.value.trim() ? 1 : 0)));
const count = ref<number | null>(null); // null = one per focus
const reviewers = computed(() => count.value ?? naturalCount.value);
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const canStart = computed(() => (focuses.value.length || custom.value.trim()) && models.value.length && verifier.value);
const estimate = computed(() => (reviewers.value <= 2 ? 'about 5–10 min' : reviewers.value <= 5 ? 'about 10–20 min' : 'about 15–25 min'));
const countNote = computed(() =>
  reviewers.value < naturalCount.value
    ? `keeps the ${reviewers.value} most useful ${reviewers.value === 1 ? 'focus' : 'focuses'}`
    : reviewers.value > naturalCount.value
      ? 'repeats focuses, spread over your models'
      : 'one per focus',
);

function start() {
  const all = focuses.value.length === state.focuses.length;
  const o: ReviewOptions = { models: models.value, verifierModel: verifier.value };
  if (!all || custom.value.trim()) o.focuses = focuses.value;
  if (custom.value.trim()) o.customFocus = custom.value.trim();
  if (count.value != null) o.reviewers = count.value;
  emit('start', o);
}
</script>

<template>
  <div class="empty">
    <div class="big"><Icon name="pr" /></div>
    <b>{{ again ? 'Review again' : 'Not reviewed yet' }}</b>
    <p>Reviewers read the change and the rest of the branch, each with one focus. A verifier then reopens every finding and drops anything it can't confirm.</p>
    <div class="cfg">
      <div class="row">
        <label>Focus</label>
        <div class="opts">
          <button v-for="f in state.focuses" :key="f.key" type="button" class="lens" :class="{ on: focuses.includes(f.key) }" :title="f.focus" @click="focuses = toggle(focuses, f.key)"><i />{{ f.title }}</button>
        </div>
      </div>
      <div class="row">
        <label>Also look at</label>
        <input v-model="custom" class="custom" maxlength="500" placeholder="Optional, e.g. the refund flow" />
      </div>
      <div class="row">
        <label>Reviewers</label>
        <div class="opts" style="align-items: center">
          <span class="stepper">
            <button type="button" aria-label="Fewer" @click="count = Math.max(1, reviewers - 1)"><Icon name="minus" /></button>
            <b>{{ reviewers }}</b>
            <button type="button" aria-label="More" @click="count = Math.min(8, reviewers + 1)"><Icon name="plus" /></button>
          </span>
          <span class="hint">{{ countNote }}</span>
        </div>
      </div>
      <div class="row">
        <label>Models</label>
        <div class="opts">
          <button v-for="m in pinnedReviewers" :key="m" type="button" class="lens" :class="{ on: models.includes(m) }" :style="{ '--c': modelColor(m) }" @click="models = toggle(models, m)"><i />{{ modelName(m) }}</button>
        </div>
      </div>
      <div class="row">
        <label>Verifier</label>
        <select v-model="verifier"><option v-for="m in state.pinned" :key="m" :value="m">{{ modelName(m) }}</option></select>
      </div>
    </div>
    <div style="display: flex; gap: 8px">
      <button v-if="again" class="btn ghost" type="button" @click="emit('cancel')">Back to the report</button>
      <button class="btn" type="button" :disabled="!canStart || busy" @click="start">Start review</button>
    </div>
    <span v-if="error" class="err">{{ error }}</span>
    <small>Read-only · runs in a separate worktree · {{ estimate }}<br />The PR's code is never run. Nothing is posted.</small>
  </div>
</template>