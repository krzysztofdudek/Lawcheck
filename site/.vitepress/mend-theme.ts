import type { Plugin } from 'vite';

interface Patch {
  file: RegExp;
  from: RegExp;
  to: string;
}

const PATCHES: Patch[] = [
  // The pages have the skip link of chrisdudek.com, which stands before both bars and leads to #main, also on a page the app finds missing.
  { file: /[\\/]theme-default[\\/]Layout\.vue$/, from: /\n\s*<VPSkipLink \/>/, to: '' },
  { file: /[\\/]theme-default[\\/]NotFound\.vue$/, from: /<div class="NotFound">([\s\S]*)<\/div>(\s*<\/template>)/, to: '<main id="main" tabindex="-1" class="NotFound">$1</main>$2' },
  // The bar is the one navigation named for the tool, as chrisdudek.com names it, and the site bar above it is the one header of the page.
  { file: /[\\/]VPNav\.vue$/, from: /<header v-if="hasNavbar" class="VPNav">([\s\S]*)<\/header>/, to: '<nav v-if="hasNavbar" aria-label="Lawcheck" class="VPNav">$1</nav>' },
  { file: /[\\/]VPNavBarMenu\.vue$/, from: /<nav\n\s+v-if="theme\.nav"\n\s+aria-labelledby="main-nav-aria-label"\n/, to: '<div\n    v-if="theme.nav"\n' },
  { file: /[\\/]VPNavBarMenu\.vue$/, from: /\s*<span id="main-nav-aria-label"[\s\S]*?<\/span>([\s\S]*)<\/nav>/, to: '$1</div>' },
  { file: /[\\/]VPNavScreenMenu\.vue$/, from: /<nav v-if="theme\.nav" class="VPNavScreenMenu">([\s\S]*)<\/nav>/, to: '<div v-if="theme.nav" class="VPNavScreenMenu">$1</div>' },
  // The theme sets each sidebar group's name in an h2, and the sidebar comes before the page in the document, so the first heading of a page would be the group's name and not its h1.
  {
    file: /[\\/]VPSidebarItem\.vue$/,
    from: /const textTag = computed\(\(\) => \{[\s\S]*?\n\}\)\n/,
    to: "const textTag = computed(() => 'p')\n",
  },
  // The list "On this page" is filled in the browser only, so its words are missing from the HTML that a reader without scripts gets; it starts from the h2 of the page instead.
  {
    file: /[\\/]VPDocAsideOutline\.vue$/,
    from: /const \{ frontmatter, theme \} = useData\(\)\n\nconst headers = shallowRef<MenuItem\[\]>\(\[\]\)\n/,
    to: "const { frontmatter, page, theme } = useData()\n\nconst headers = shallowRef<MenuItem[]>(page.value.headers.filter((h) => h.level === 2).map(({ title, link }) => ({ title, link, level: 2 })) as MenuItem[])\n",
  },
  // The bar learns that the page has a menu only when the script runs, and its parts would move then.
  {
    file: /[\\/]VPNavBar\.vue$/,
    from: /const classes = ref<Record<string, boolean>>\(\{\}\)\n/,
    to: "const classes = ref<Record<string, boolean>>({ 'has-sidebar': hasSidebar.value })\n",
  },
  // The menu of a phone hands the focus to its frame, which Safari does not let take it. The list inside the frame can.
  {
    file: /[\\/]VPSidebar\.vue$/,
    from: /( {4}:class="\{ open \}"\n) {4}ref="navEl"\n([\s\S]*?<nav\n)/,
    to: '$1$2      ref="navEl"\n',
  },
  // The theme's <main> holds the text alone, and here the title of the page stands in the band above the text, so <main> takes in the band.
  { file: /[\\/]VPDoc\.vue$/, from: /<div\n {4}class="VPDoc"/, to: '<main\n    id="main"\n    tabindex="-1"\n    class="VPDoc"' },
  { file: /[\\/]VPDoc\.vue$/, from: /<main class="main">([\s\S]*?)<\/main>/, to: '<div class="main">$1</div>' },
  { file: /[\\/]VPDoc\.vue$/, from: /(<slot name="doc-bottom" \/>\n) {2}<\/div>/, to: '$1  </main>' },
  // The search box calls itself a button with a list of options inside, and each option holds a link. A screen reader then finds no link and no field in it.
  {
    file: /[\\/]VPLocalSearchBox\.vue$/,
    from: /role="button"\n\s+:aria-owns="[^"]*"\n\s+aria-expanded="true"\n\s+aria-haspopup="listbox"\n/,
    to: 'role="dialog"\n      aria-modal="true"\n',
  },
  {
    file: /[\\/]VPLocalSearchBox\.vue$/,
    from: /aria-autocomplete="both"\n/,
    to: 'role="combobox"\n            aria-autocomplete="list"\n            :aria-expanded="results?.length ? \'true\' : \'false\'"\n',
  },
  {
    file: /[\\/]VPLocalSearchBox\.vue$/,
    from: /:id="'localsearch-item-' \+ index"\n\s+:aria-selected="[^"]*"\n\s+role="option"\n/,
    to: 'role="presentation"\n',
  },
  {
    file: /[\\/]VPLocalSearchBox\.vue$/,
    from: /:aria-label="\[\.\.\.p\.titles[^"]*"\n/,
    to: ':id="\'localsearch-item-\' + index"\n              :aria-selected="selectedIndex === index ? \'true\' : \'false\'"\n              role="option"\n',
  },
  // The box takes the focus before its trap notes who had it, so the trap gives it back to a field that is gone, and a reader with a keyboard starts at the top again.
  {
    file: /[\\/]VPLocalSearchBox\.vue$/,
    from: /const vitePressData = useData\(\)\n/,
    to: `const vitePressData = useData()
const opener = document.activeElement as HTMLElement | null
onBeforeUnmount(() => setTimeout(() => {
  if (document.activeElement === document.body) opener?.focus({ preventScroll: true })
}))
`,
  },
  { file: /[\\/]VPLocalSearchBox\.vue$/, from: /<kbd :aria-label=/g, to: '<kbd role="img" :aria-label=' },
  {
    file: /[\\/]VPLocalNavOutlineDropdown\.vue$/,
    from: /<div v-if="open" ref="items" class="items"/,
    to: '<div v-if="open" ref="items" class="items" role="navigation" :aria-label="resolveTitle(theme)"',
  },
];

// VitePress gives no setting for any of these. An update that changes the lines read here stops the build.
export function mendTheme(): Plugin {
  return {
    name: 'lawcheck-mend-theme',
    enforce: 'pre',
    transform(code, id) {
      const patches = PATCHES.filter((patch) => patch.file.test(id));
      if (patches.length === 0) return;
      return patches.reduce((text, { from, to }) => {
        if (!from.test(text)) throw new Error(`docs site: ${id} no longer reads the way site/.vitepress/mend-theme.ts expects`);
        return text.replace(from, to);
      }, code);
    },
  };
}
