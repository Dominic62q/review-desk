<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { state } from '../store';
import { modelColor, modelName } from '../format';
import type { ReviewOptions } from '../types';

const props = defineProps<{ again: boolean; busy: boolean; error: string; lines: number; files: number }>();
const emit = defineEmits<{ start: [ReviewOptions]; cancel: [] }>();

const focuses = ref<string[]>(state.focuses.map((f) => f.key));
const custom = ref('');
const pinnedReviewers = computed(() => state.pinned);
// Defaults come from the engine (src/config.ts MODELS) when they are pinned.
const pickReviewer = (p: string[]) => (p.includes(state.defaults.reviewer) ? state.defaults.reviewer : p.find((m) => !/#max$/.test(m)) ?? p[0]);
const pickVerifier = (p: string[]) => (p.includes(state.defaults.verifier) ? state.defaults.verifier : p.find((m) => /#max$/.test(m)) ?? p[p.length - 1] ?? '');
const models = ref<string[]>([pickReviewer(state.pinned)].filter(Boolean) as string[]);
const verifier = ref(pickVerifier(state.pinned));
watch(
  () => state.pinned,
  (p) => {
    models.value = models.value.filter((m) => p.includes(m));
    if (!models.value.length && p.length) models.value = [pickReviewer(p)];
    if (!p.includes(verifier.value)) verifier.value = pickVerifier(p);
  },
);

const naturalCount = computed(() => Math.max(1, focuses.value.length + (custom.value.trim() ? 1 : 0)));
const count = ref<number | null>(null); // null = one per focus (or auto)
// Auto mode: nothing picked by hand. Same rule as the engine (src/review.ts planReviewers).
const auto = computed(() => count.value == null && focuses.value.length === state.focuses.length && !custom.value.trim());
const autoCount = computed(() => (props.lines > 600 && props.files > 1 ? state.focuses.length : props.lines > 60 && props.files > 1 ? 2 : 1));
const reviewers = computed(() => count.value ?? (auto.value ? autoCount.value : naturalCount.value));
function backToAuto() {
  count.value = null;
  focuses.value = state.focuses.map((f) => f.key);
  custom.value = '';
}
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const canStart = computed(() => (focuses.value.length || custom.value.trim()) && models.value.length && verifier.value);
const estimate = computed(() => (props.lines <= 60 ? 'about 1–3 min' : props.lines <= 600 ? 'about 3–8 min' : 'about 8–20 min'));
const countNote = computed(() =>
  auto.value
    ? reviewers.value === 1
      ? `Auto: ${props.lines} changed lines, so one reviewer checks every focus`
      : reviewers.value === 2
        ? 'Auto: two reviewers check every focus, files split between them'
        : 'Auto: a big change, so one reviewer per focus'
    : reviewers.value < naturalCount.value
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
    <p>Reviewers read the change and the code it touches. A verifier reopens each finding as soon as it comes in and drops anything it can't confirm.</p>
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
          <button v-if="!auto" type="button" class="auto-b" @click="backToAuto">Back to auto</button>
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