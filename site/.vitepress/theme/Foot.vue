<script setup lang="ts">
import { useData, withBase } from 'vitepress';

const { theme } = useData();
const { author, links, version } = theme.value.foot;
</script>

<template>
  <section class="foot">
    <p class="links"><a v-for="link in links" :key="link.link" :href="withBase(link.link)" :target="link.link.startsWith('/') ? undefined : '_self'">{{ link.text }}</a></p>
    <p>Made by <a :href="author.url" target="_self">{{ author.name }}</a>. These pages describe <span class="version">{{ version }}</span>, free and open source under the MIT license.</p>
  </section>
</template>
