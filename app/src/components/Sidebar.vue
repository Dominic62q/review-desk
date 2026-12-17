<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import ModelPicker from './ModelPicker.vue';
import { counts, loadRepos, selectRepo, setPinned, state, type View } from '../store';
import { colorFor, modelColor, modelName } from '../format';
import { say } from '../ui';

const filter = ref('');
const picking = ref(false);
const projects = computed(() => {
  const f = filter.value.trim().toLowerCase();
  const order = [...state.recent.filter((r) => state.repos.includes(r)), ...state.repos.filter((r) => !state.recent.includes(r))];
  return order.filter((r) => !f || r.toLowerCase().includes(f));
});
const setView = (v: View) => {
  state.view = state.view === v ? '' : v;
  state.agentOpen = false;
};
const name = (r: string) => r.split('/')[1];
// Owner is only shown when two projects have the same name.
const shared = computed(() => {
  const seen = new Map<string, number>();
  for (const r of state.repos) seen.set(name(r).toLowerCase(), (seen.get(name(r).toLowerCase()) ?? 0) + 1);
  return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
});
const unpinning = ref('');
async function unpin(m: string) {
  if (state.pinned.length <= 1 || unpinning.value) return;
  unpinning.value = m;
  try {
    await setPinned(state.pinned.filter((x) => x !== m));
  } catch (e: any) {
    say(e.message);
  } finally {
    unpinning.value = '';
  }
}
</script>

<template>
  <aside class="side">
    <div class="sec">Views</div>
    <button type="button" class="si" :class="{ on: state.view === 'need' }" @click="setView('need')"><Icon name="inbox" /><span class="nm"><span>Needs review</span></span><span v-if="counts.need" class="ct">{{ counts.need }}</span></button>
    <button type="button" class="si" :class="{ on: state.view === 'running' }" @click="setView('running')"><Icon name="eye" /><span class="nm"><span>Reviewing</span></span><i v-if="counts.running" class="live" /><span v-if="counts.running" class="ct">{{ counts.running }}</span></button>
    <button type="button" class="si" :class="{ on: state.view === 'done' }" @click="setView('done')"><Icon name="done" /><span class="nm"><span>Reviewed</span></span><span v-if="counts.done" class="ct">{{ counts.done }}</span></button>

    <div class="sec">Projects<button type="button" class="refresh" :disabled="state.reposLoading" title="Refresh projects" aria-label="Refresh projects" @click="loadRepos(true)"><span :class="{ spin: state.reposLoading }"><Icon name="refresh" /></span></button></div>
    <input v-if="state.repos.length > 8 || filter" v-model="filter" class="pfilter" placeholder="Filter projects" />
    <div class="projects">
      <div v-if="state.reposLoading && !state.repos.length" class="skel" style="height: 32px; margin: 2px" />
      <button v-for="r in projects" :key="r" type="button" class="si proj" :class="{ on: r === state.repo }" :title="r" @click="selectRepo(r)">
        <span class="pi" :style="{ background: colorFor(r) }">{{ name(r)[0].toUpperCase() }}</span>
        <span class="pn">{{ name(r) }}</span>
        <small v-if="shared.has(name(r).toLowerCase())" class="own">{{ r.split('/')[0] }}</small>
        <span v-if="state.openCounts[r]" class="pc" :title="`${state.openCounts[r]} open`">{{ state.openCounts[r] }}</span>
      </button>
    </div>

    <div class="models">
      <div class="sec">Pinned models<button type="button" @click="picking = !picking">Edit</button></div>
      <div v-for="m in state.pinned" :key="m" class="mrow">
        <i :style="{ background: modelColor(m) }" />
        <span>{{ modelName(m) }}</span>
        <button v-if="state.pinned.length > 1" type="button" class="unpin" :disabled="unpinning === m" :title="`Unpin ${modelName(m)}`" :aria-label="`Unpin ${modelName(m)}`" @click="unpin(m)"><Icon name="x" /></button>
      </div>
      <Transition name="popin"><ModelPicker v-if="picking" @close="picking = false" /></Transition>
    </div>
  </aside>
</template>