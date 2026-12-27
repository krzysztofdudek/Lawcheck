import DefaultTheme from 'vitepress/theme-without-fonts';
import { useData } from 'vitepress';
import { h, onMounted, provide, watch } from 'vue';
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
    // Before the site bar has scrolled away, the foot of the menu is below the window.
    if (here.top < top || here.bottom > Math.min(bottom, innerHeight)) menu.scrollTop += here.top - top - height / 3;
  });
}

// VitePress marks no link of its bar with aria-current. "Docs" leads to the first page: there it is the page itself, elsewhere the part the page belongs to.
function markDocs(first: boolean): void {
  document.querySelector('.VPNavBarMenuLink')?.setAttribute('aria-current', first ? 'page' : 'true');
}

// Below 768 px the styles show "Docs" before the search. The keyboard goes by the order of the document, so the menu moves there as well.
function orderBar(narrow: boolean): void {
  const search = document.querySelector('.VPNavBarSearch');
  const menu = document.querySelector('.VPNavBarMenu');
  if (search && menu) search.parentElement!.insertBefore(narrow ? menu : search, narrow ? search : menu);
}

export default {
  extends: DefaultTheme,
  Layout: {
    setup() {
      const { isDark, page } = useData();
      const first = () => page.value.relativePath === 'index.md';
      onMounted(() => markDocs(first()));
      watch(() => page.value.relativePath, () => markDocs(first()), { flush: 'post' });
      onMounted(() => {
        const narrow = matchMedia('(max-width: 767px)');
        orderBar(narrow.matches);
        narrow.addEventListener('change', () => orderBar(narrow.matches));
      });
      onMounted(showPlace);
      watch(() => page.value.relativePath, showPlace, { flush: 'post' });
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
