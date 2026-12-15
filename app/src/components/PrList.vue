<script setup lang="ts">
import Icon from './Icon.vue';
import StatusChip from './StatusChip.vue';
import { isOutdated, latestByPR, loadPRs, state, visiblePRs } from '../store';
import { colorFor, initials } from '../format';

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
    <div class="rows">
      <template v-if="state.prsLoading && !state.prs.length"><div v-for="i in 5" :key="i" class="skel" /></template>
      <div v-else-if="state.prsError" class="list-note err">{{ state.prsError }}</div>
      <div v-else-if="!visiblePRs.length" class="list-note">{{ state.query ? 'No pull requests match your search.' : state.view ? 'Nothing here right now.' : state.prState === 'open' ? 'No open pull requests. Switch to All to see merged and closed ones.' : 'No pull requests yet.' }}</div>
      <button v-for="p in visiblePRs" :key="p.number" type="button" class="pr" :class="{ on: p.number === state.selected }" @click="state.selected = p.number">
        <div class="tl"><span class="num">#{{ p.number }}</span><span class="tt">{{ p.title }}</span></div>
        <div class="mt">
          <span class="av" :style="{ background: colorFor(p.author.login) }" :title="p.author.login">{{ initials(p.author.login) }}</span>
          <span class="br"><Icon name="branch" /><span class="bt">{{ p.headRefName }}</span></span>
          <span v-if="p.isCrossRepository" class="tag fork">fork</span>
          <span v-if="p.state !== 'OPEN'" class="tag">{{ p.state.toLowerCase() }}</span>
          <span class="diff"><span class="a">+{{ p.additions }}</span><span class="d">−{{ p.deletions }}</span></span>
          <StatusChip :review="latestByPR.get(p.number)" :outdated="isOutdated(p)" />
        </div>
      </button>
    </div>
  </section>
</template>