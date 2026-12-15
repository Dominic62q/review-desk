<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import ModelPicker from './ModelPicker.vue';
import { counts, selectRepo, state, type View } from '../store';
import { colorFor, modelColor, modelName } from '../format';

const filter = ref('');
const picking = ref(false);
const projects = computed(() => {
  const f = filter.value.trim().toLowerCase();
  const order = [...state.recent.filter((r) => state.repos.includes(r)), ...state.repos.filter((r) => !state.recent.includes(r))];
  return order.filter((r) => !f || r.toLowerCase().includes(f));
});
const setView = (v: View) => (state.view = state.view === v ? '' : v);
const name = (r: string) => r.split('/')[1];
</script>

<template>
  <aside class="side">
    <div class="sec">Views</div>
    <button type="button" class="si" :class="{ on: state.view === 'need' }" @click="setView('need')"><Icon name="inbox" /><span class="nm"><span>Needs review</span></span><span class="ct">{{ counts.need }}</span></button>
    <button type="button" class="si" :class="{ on: state.view === 'running' }" @click="setView('running')"><Icon name="eye" /><span class="nm"><span>Reviewing</span></span><i v-if="counts.running" class="live" /><span class="ct">{{ counts.running }}</span></button>
    <button type="button" class="si" :class="{ on: state.view === 'done' }" @click="setView('done')"><Icon name="done" /><span class="nm"><span>Reviewed</span></span><span class="ct">{{ counts.done }}</span></button>

    <div class="sec">Projects</div>
    <input v-if="state.repos.length > 8" v-model="filter" class="pfilter" placeholder="Filter projects" />
    <div class="projects">
      <div v-if="state.reposLoading" class="skel" style="height: 32px; margin: 2px" />
      <button v-for="r in projects" :key="r" type="button" class="si" :class="{ on: r === state.repo }" @click="selectRepo(r)">
        <span class="pi" :style="{ background: colorFor(r) }">{{ name(r)[0].toUpperCase() }}</span>
        <span class="nm"><span>{{ name(r) }}</span><small>{{ r }}</small></span>
        <span v-if="state.openCounts[r] != null" class="ct">{{ state.openCounts[r] }}</span>
      </button>
    </div>

    <div class="models">
      <div class="sec">Pinned models<button type="button" @click="picking = !picking">Edit</button></div>
      <div v-for="m in state.pinned" :key="m" class="mrow"><i :style="{ background: modelColor(m) }" /><span>{{ modelName(m) }}</span></div>
      <Transition name="popin"><ModelPicker v-if="picking" @close="picking = false" /></Transition>
    </div>
  </aside>
</template>