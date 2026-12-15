<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import { setPinned, state } from '../store';
import { modelColor, modelName } from '../format';
import { say } from '../ui';

const emit = defineEmits<{ close: [] }>();
const draft = ref<string[]>([...state.pinned]);
const q = ref('');
const VARIANTS = ['', 'low', 'high', 'max'];
const base = (m: string) => m.split('#')[0];
const shown = computed(() => {
  const s = q.value.trim().toLowerCase();
  const all = [...new Set([...state.allModels, ...state.pinned.map(base)])];
  const list = all.filter((m) => !s || m.toLowerCase().includes(s) || modelName(m).toLowerCase().includes(s));
  // Pinned models first.
  return list.sort((a, b) => Number(isOn(b)) - Number(isOn(a)));
});
const isOn = (m: string) => draft.value.some((d) => base(d) === m);
const expanded = ref<string>('');
const flip = (id: string) => (draft.value = draft.value.includes(id) ? draft.value.filter((d) => d !== id) : [...draft.value, id]);
const saving = ref(false);
async function save() {
  saving.value = true;
  try {
    await setPinned(draft.value);
    say('Pinned models saved');
    emit('close');
  } catch (e: any) {
    say(e.message);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="picker" role="dialog" aria-label="Pinned models">
    <header><b>Pinned models</b><p>Pinned models show up in the review setup and can be named in chat. Pick an effort level where a model supports it.</p></header>
    <input v-model="q" placeholder="Search models" />
    <div class="ml">
      <template v-for="m in shown" :key="m">
        <button type="button" class="mi" :class="{ on: isOn(m) }" @click="expanded = expanded === m ? '' : m">
          <i :style="{ background: modelColor(m) }" /><span>{{ modelName(m) }}</span><small>{{ m.split('/')[0] }}</small><span class="tick" style="flex: none"><Icon name="check" /></span>
        </button>
        <div v-if="expanded === m || isOn(m)" class="var">
          <button v-for="v in VARIANTS" :key="v" type="button" :class="{ on: draft.includes(v ? `${m}#${v}` : m) }" @click="flip(v ? `${m}#${v}` : m)">{{ v ? v[0].toUpperCase() + v.slice(1) : 'Default' }}</button>
        </div>
      </template>
    </div>
    <footer>
      <span>{{ draft.length }} pinned</span>
      <button class="btn ghost" type="button" style="height: 28px; padding: 0 14px; font-size: 12px" @click="emit('close')">Cancel</button>
      <button class="btn" type="button" style="height: 28px; padding: 0 14px; font-size: 12px" :disabled="!draft.length || saving" @click="save">Save</button>
    </footer>
  </div>
</template>