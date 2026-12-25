import DefaultTheme from 'vitepress/theme-without-fonts';
import { useData } from 'vitepress';
import { h, onMounted, provide, watch, watchEffect } from 'vue';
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

// The menu is longer than most screens, and the page a reader is on can stand below its edge.
function showPlace(): void {
  requestAnimationFrame(() => {
    const menu = document.querySelector('.VPSidebar');
    const here = menu?.querySelector('.is-active > .item > .link')?.getBoundingClientRect();
    if (!menu || !here) return;
    const { top, bottom, height } = menu.getBoundingClientRect();
    if (here.top < top || here.bottom > bottom) menu.scrollTop += here.top - top - height / 3;
  });
}

export default {
  extends: DefaultTheme,
  Layout: {
    setup() {
      const { isDark, page, theme } = useData();
      onMounted(showPlace);
      watch(() => page.value.relativePath, showPlace, { flush: 'post' });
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
