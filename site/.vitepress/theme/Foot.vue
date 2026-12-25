<script setup lang="ts">
import { useData } from 'vitepress';

const { theme } = useData();
const { author, links, version } = theme.value.foot;
</script>

<template>
  <footer class="foot">
    <p class="links"><a v-for="link in links" :key="link.link" :href="link.link">{{ link.text }}</a></p>
    <p>Made by <a :href="author.url">{{ author.name }}</a>. These pages describe <span class="version">{{ version }}</span>, free and open source under the MIT license.</p>
  </footer>
</template>
