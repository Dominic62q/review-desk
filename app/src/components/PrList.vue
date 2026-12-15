<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import Icon from './Icon.vue';
import StatusChip from './StatusChip.vue';
import { isOutdated, latestByPR, loadPRs, state, visiblePRs } from '../store';

const rowsEl = ref<HTMLElement | null>(null);
watch(
  () => state.selected,
  async () => {
    await nextTick();
    rowsEl.value?.querySelector<HTMLElement>('.pr.on')?.scrollIntoView({ block: 'nearest' });
  },
);

const setState = (s: 'open' | 'all') => {
  if (state.prState === s) return;
  state.prState = s;
  void loadPRs();
};
const VIEW_NAMES = { need: 'needing review', running: 'being reviewed', done: 'reviewed' } as const;
</script>

<template>
  <section class="list">
    <div class="l-head">
      <b>{{ state.repo.split('/')[1] ?? 'No project' }}</b>
      <span>{{ visiblePRs.length }} {{ state.view ? VIEW_NAMES[state.view] : state.prState === 'open' ? 'open' : 'pull requests' }}</span>
      <button type="button" class="refresh" :disabled="state.prsLoading" title="Refresh pull requests" @click="loadPRs()"><span :class="{ spin: state.prsLoading }"><Icon name="refresh" /></span></button>
      <div class="seg" style="margin-left: 0">
        <button type="button" :class="{ on: state.prState === 'open' }" @click="setState('open')">Open</button>
        <button type="button" :class="{ on: state.prState === 'all' }" @click="setState('all')">All</button>
      </div>
    </div>
    <div ref="rowsEl" class="rows">
      <template v-if="state.prsLoading && !state.prs.length"><div v-for="i in 5" :key="i" class="skel" /></template>
      <div v-else-if="state.prsError" class="list-note err">{{ state.prsError }}</div>
      <div v-else-if="!visiblePRs.length" class="list-note">{{ state.query ? 'No pull requests match your search.' : state.view ? 'Nothing here right now.' : state.prState === 'open' ? 'No open pull requests. Switch to All to see merged and closed ones.' : 'No pull requests yet.' }}</div>
      <button v-for="p in visiblePRs" :key="p.number" type="button" class="pr" :class="{ on: p.number === state.selected }" @click="state.selected = p.number">
        <div class="r1">
          <span class="tt">{{ p.title }}</span>
          <StatusChip compact :review="latestByPR.get(p.number)" :outdated="isOutdated(p)" />
        </div>
        <div class="r2">
          <span class="num">#{{ p.number }}</span>
          <span class="who">{{ p.author.login }}</span>
          <span class="bt" :title="p.headRefName">{{ p.headRefName }}</span>
          <span v-if="p.isCrossRepository" class="fork">fork</span>
          <!-- merged is the quiet default in "All"; only open and closed are labelled -->
          <span v-if="p.state === 'CLOSED'" class="pst">Closed</span>
          <span v-else-if="p.state === 'OPEN' && state.prState === 'all'" class="pst open">Open</span>
          <span class="diff"><span class="a">+{{ p.additions }}</span><span class="d">−{{ p.deletions }}</span></span>
        </div>
      </button>
    </div>
  </section>
</template>