<script setup lang="ts">
import { computed } from 'vue';
import Icon from './Icon.vue';
import type { ReviewRow } from '../types';

const props = defineProps<{ review?: ReviewRow; outdated?: boolean; compact?: boolean }>();
const chip = computed(() => {
  const r = props.review;
  if (!r) return { text: 'Not reviewed', tone: '', icon: '' };
  if (props.outdated) return { text: 'Outdated', tone: 'old', icon: 'refresh', title: 'New commits since this review' };
  if (r.status === 'queued') return { text: 'Waiting', tone: 'run', icon: 'ring' };
  if (r.status === 'running') return { text: 'Reviewing', tone: 'run', icon: 'spin' };
  if (r.status === 'done') return r.confirmed ? { text: `${r.confirmed} ${r.confirmed === 1 ? 'bug' : 'bugs'}`, tone: 'bugs', icon: 'warn' } : { text: 'Clean', tone: 'clean', icon: 'check' };
  if (r.status === 'failed') return { text: 'Failed', tone: 'bad', icon: 'x' };
  return { text: 'Stopped', tone: '', icon: 'stop' };
});
</script>
<template>
  <span v-if="!(compact && !review)" class="st" :class="{ cmp: compact }" :data-tone="chip.tone" :title="'title' in chip ? chip.title : undefined">
    <span v-if="chip.icon" class="ic"><Icon :name="chip.icon" /></span>
    <Transition name="chipswap" mode="out-in"><span :key="chip.text">{{ chip.text }}</span></Transition>
  </span>
</template>