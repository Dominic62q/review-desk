<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { state } from '../store';
import { modelColor, modelName } from '../format';
import type { ReviewOptions } from '../types';

const props = defineProps<{ again: boolean; busy: boolean; error: string; lines: number; files: number }>();
const emit = defineEmits<{ start: [ReviewOptions]; cancel: [] }>();

const focuses = ref<string[]>(state.focuses.map((f) => f.key));
const custom = ref('');
const pinnedReviewers = computed(() => state.pinned);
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
  { deep: true },
);

const naturalCount = computed(() => Math.max(1, focuses.value.length + (custom.value.trim() ? 1 : 0)));
const count = ref<number | null>(null);
const auto = computed(() => count.value == null && focuses.value.length === state.focuses.length && !custom.value.trim());
const autoCount = computed(() => (props.files < 2 || props.lines <= 60 ? 1 : Math.min(6, Math.ceil(props.lines / 150))));
const reviewers = computed(() => count.value ?? (auto.value ? autoCount.value : naturalCount.value));

function backToAuto() {
  count.value = null;
  focuses.value = state.focuses.map((f) => f.key);
  custom.value = '';
}
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const canStart = computed(() => (focuses.value.length || custom.value.trim()) && models.value.length && verifier.value);
const estimate = computed(() => (auto.value ? (props.lines <= 60 ? '2–4 min' : '3–6 min') : props.lines <= 600 ? '3–8 min' : '8–20 min'));
const sizingNote = computed(() =>
  auto.value
    ? `Auto-sized to ${props.files} ${props.files === 1 ? 'file' : 'files'}`
    : reviewers.value < naturalCount.value
      ? `Top ${reviewers.value} ${reviewers.value === 1 ? 'focus' : 'focuses'}`
      : reviewers.value > naturalCount.value
        ? 'Repeats focuses across models'
        : 'One per focus',
);

function start() {
  const all = focuses.value.length === state.focuses.length;
  const activeModels = models.value.filter((m) => state.pinned.includes(m));
  const activeVerifier = state.pinned.includes(verifier.value) ? verifier.value : pickVerifier(state.pinned);
  const o: ReviewOptions = {
    models: activeModels.length ? activeModels : [pickReviewer(state.pinned)].filter(Boolean),
    verifierModel: activeVerifier,
  };
  if (!all || custom.value.trim()) o.focuses = focuses.value;
  if (custom.value.trim()) o.customFocus = custom.value.trim();
  if (count.value != null) o.reviewers = count.value;
  emit('start', o);
}

const root = ref<HTMLElement | null>(null);
function onKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && root.value?.offsetParent && canStart.value && !props.busy) {
    e.preventDefault();
    start();
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div ref="root" class="empty">
    <div class="big"><Icon name="pr" /></div>
    <b>{{ again ? 'Review again' : 'Not reviewed yet' }}</b>
    <p>Parallel read-only reviewers inspect the change and its callers. A separate verifier confirms every finding before reporting.</p>

    <div class="cfg-card">
      <!-- 1. Sizing & reviewers -->
      <div class="cfg-sec inline">
        <div class="cfg-meta">
          <span class="cfg-lbl">Reviewers</span>
          <span class="cfg-sub">{{ sizingNote }}</span>
        </div>
        <div class="cfg-ctrl">
          <button v-if="!auto" type="button" class="cfg-reset" @click="backToAuto">Auto</button>
          <span class="stepper">
            <button type="button" aria-label="Fewer" @click="count = Math.max(1, reviewers - 1)"><Icon name="minus" /></button>
            <b>{{ auto ? 'Auto' : reviewers }}</b>
            <button type="button" aria-label="More" @click="count = Math.min(8, reviewers + 1)"><Icon name="plus" /></button>
          </span>
        </div>
      </div>

      <!-- 2. Focus lenses + custom prompt -->
      <div class="cfg-sec">
        <div class="cfg-top">
          <span class="cfg-lbl">Focus</span>
          <span class="cfg-sub">{{ focuses.length }} of {{ state.focuses.length }} selected</span>
        </div>
        <div class="lens-grid">
          <button
            v-for="f in state.focuses"
            :key="f.key"
            type="button"
            class="tile"
            :class="{ on: focuses.includes(f.key) }"
            :title="f.focus"
            @click="focuses = toggle(focuses, f.key)"
          >
            <i /><span>{{ f.title }}</span>
          </button>
        </div>
        <input v-model="custom" class="cfg-input" maxlength="500" placeholder="Also look at… (optional, e.g. the refund flow)" />
      </div>

      <!-- 3. Reviewer models (uniform 2-col grid) -->
      <div class="cfg-sec">
        <div class="cfg-top">
          <span class="cfg-lbl">Reviewer models</span>
          <span class="cfg-sub">{{ models.length }} active</span>
        </div>
        <div class="model-grid">
          <button
            v-for="m in pinnedReviewers"
            :key="m"
            type="button"
            class="mtile"
            :class="{ on: models.includes(m) }"
            :style="{ '--c': modelColor(m) }"
            @click="models = toggle(models, m)"
          >
            <i />
            <span>{{ modelName(m) }}</span>
            <Icon v-if="models.includes(m)" name="check" />
          </button>
        </div>
      </div>

      <!-- 4. Verifier -->
      <div class="cfg-sec inline">
        <div class="cfg-meta">
          <span class="cfg-lbl">Verifier</span>
          <span class="cfg-sub">Re-checks every finding</span>
        </div>
        <div class="ver-sel">
          <i :style="{ background: modelColor(verifier) }" />
          <select v-model="verifier">
            <option v-for="m in state.pinned" :key="m" :value="m">{{ modelName(m) }}</option>
          </select>
          <Icon name="down" />
        </div>
      </div>
    </div>

    <div class="start-acts">
      <button v-if="again" class="btn ghost" type="button" @click="emit('cancel')">Back to report</button>
      <button class="btn" type="button" :disabled="!canStart || busy" @click="start">Start review<kbd class="kbd btn-kbd">⌘↵</kbd></button>
    </div>
    <span v-if="error" class="err">{{ error }}</span>
    <small>Read-only · throwaway worktree · ~{{ estimate }} · nothing is posted</small>
  </div>
</template>
