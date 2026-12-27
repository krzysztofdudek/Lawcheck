<script setup lang="ts">
import { computed } from 'vue';
import { useData, withBase } from 'vitepress';
import type { Place } from '../place.ts';

const { frontmatter } = useData();
const place = computed<Place | undefined>(() => frontmatter.value.place);
</script>

<template>
  <div v-if="place" class="onward">
    <nav v-if="place.related.length > 0" class="related" aria-labelledby="related-pages">
      <h2 id="related-pages">Related pages</h2>
      <ul>
        <li v-for="page in place.related" :key="page.link"><a :href="withBase(page.link)">{{ page.text }}</a></li>
      </ul>
    </nav>
    <nav class="pager" aria-label="The pages before and after this one">
      <a v-if="place.previous" class="back" :href="withBase(place.previous.link)"><small>Previous</small>{{ place.previous.text }}</a>
      <a v-if="place.next" class="on" :href="withBase(place.next.link)"><small>Next</small>{{ place.next.text }}</a>
    </nav>
    <p v-if="place.changed" class="changed">This page changed on <time :datetime="place.changed.date">{{ place.changed.text }}</time>.</p>
  </div>
</template>
