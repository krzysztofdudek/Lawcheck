import DefaultTheme from 'vitepress/theme-without-fonts';
import { useData } from 'vitepress';
import { h, provide, watchEffect } from 'vue';
import 'virtual:lawcheck-brand.css';
import '../../theme/headline.css';
import '../../theme/fonts.css';
import './frame.css';
import './text.css';
import Chapter from './Chapter.vue';
import Foot from './Foot.vue';
import Onward from './Onward.vue';
import Opening from './Opening.vue';

const Wordmark = (): unknown => h('span', { class: 'name' }, 'Lawcheck');

export default {
  extends: DefaultTheme,
  Layout: {
    setup() {
      const { isDark, theme } = useData();
      // The bar of a phone's browser takes the color of the page, and a reader can change that with the switch.
      watchEffect(() => {
        if (import.meta.env.SSR) return;
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.value.grounds[isDark.value ? 'dark' : 'light']);
      });
      // The parts of a page would fade to the other colors at different speeds.
      provide('toggle-appearance', () => {
        const { classList } = document.documentElement;
        classList.add('switching');
        isDark.value = !isDark.value;
        requestAnimationFrame(() => requestAnimationFrame(() => classList.remove('switching')));
      });
      return () => h(DefaultTheme.Layout, null, {
        'nav-bar-title-before': Wordmark,
        'doc-top': () => h(Opening),
        'doc-before': () => h(Chapter),
        'doc-after': () => h(Onward),
        'layout-bottom': () => h(Foot),
      });
    },
  },
};
