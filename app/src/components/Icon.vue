<script setup lang="ts">
import { ICONS } from '../icons';
defineProps<{ name: string }>();
</script>
<template><span class="icon" v-html="ICONS[name]" /></template>
<style scoped>.icon{display:contents}</style>