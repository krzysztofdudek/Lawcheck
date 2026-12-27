<script setup lang="ts">
import { computed } from 'vue';
import { useData, withBase } from 'vitepress';
import type { Place } from '../place.ts';

const { frontmatter } = useData();
const place = computed<Place | undefined>(() => frontmatter.value.place);
</script>

<template>
  <header v-if="place" class="opening" :class="{ first: place.groups }">
    <nav v-if="place.trail.length > 0" class="trail" aria-label="Breadcrumb">
      <ol>
        <li v-for="step in place.trail" :key="step.link"><a :href="withBase(step.link)" :target="step.link.startsWith('/') ? undefined : '_self'">{{ step.text }}</a></li>
        <li><span aria-current="page">{{ place.heading }}</span></li>
      </ol>
    </nav>
    <h1 :id="place.slug" tabindex="-1">{{ place.heading }}</h1>
    <template v-if="place.groups">
      <h2>What do you want to do?</h2>
      <div class="groups">
        <div v-for="group in place.groups" :key="group.name">
          <h3>{{ group.name }}</h3>
          <ul class="tasks">
            <li v-for="task in group.tasks" :key="task.link"><a :class="task.kind" :href="withBase(task.link)">{{ task.text }}</a></li>
          </ul>
        </div>
      </div>
    </template>
  </header>
</template>
