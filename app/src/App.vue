<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import Icon from './components/Icon.vue';
import Sidebar from './components/Sidebar.vue';
import PrList from './components/PrList.vue';
import PrPane from './components/PrPane.vue';
import { followStatuses, loadBasics, refreshOnFocus, state } from './store';
import { toast } from './ui';
import type { PRSummary } from './types';

onMounted(() => {
  void loadBasics();
  followStatuses();
  refreshOnFocus();
});

// Panes stay mounted (hidden) after a visit, so switching PRs keeps live runs and scroll position.
const MAX_PANES = 8;
const mounted = ref<{ key: string; repo: string; pr: PRSummary }[]>([]);
const currentKey = computed(() => (state.selected ? `${state.repo}#${state.selected}` : ''));
watch(
  [currentKey, () => state.prs],
  () => {
    const pr = state.prs.find((p) => p.number === state.selected);
    if (!pr) return;
    const key = currentKey.value;
    const i = mounted.value.findIndex((m) => m.key === key);
    if (i >= 0) mounted.value[i].pr = pr;
    else mounted.value = [...mounted.value, { key, repo: state.repo, pr }].slice(-MAX_PANES);
  },
  { immediate: true },
);
const hasCurrent = computed(() => mounted.value.some((m) => m.key === currentKey.value));
</script>

<template>
  <div class="window">
    <header class="bar">
      <div class="ttl">Review Desk <span>· Pull requests</span></div>
      <div class="sp" />
      <label class="search"><Icon name="search" /><input v-model="state.query" placeholder="Search PRs, branches, people" /></label>
      <div class="chip"><i :class="{ off: !state.online }" />{{ state.online ? (state.me ? `gh · ${state.me}` : 'Connecting') : 'Review service offline' }}</div>
    </header>
    <div class="body">
      <Sidebar />
      <PrList />
      <section class="detail">
        <PrPane v-for="m in mounted" v-show="m.key === currentKey" :key="m.key" :pr="m.pr" :repo="m.repo" :active="m.key === currentKey" />
        <div v-if="!hasCurrent" class="nothing">{{ state.prsLoading ? 'Loading pull requests…' : 'Pick a pull request' }}</div>
      </section>
    </div>
    <Transition name="toast"><div v-if="toast" class="toast">{{ toast }}</div></Transition>
  </div>
</template>