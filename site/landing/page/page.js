import { brand } from './parts/brand.js';
import { byline } from './parts/byline.js';
import { check } from './parts/check.js';
import { footer } from './parts/footer.js';
import { install } from './parts/install.js';
import { languageCount } from './parts/languages.js';
import { license } from './parts/license.js';
import { machine } from './parts/machine.js';
import { nav } from './parts/nav.js';

export const page = { brand, nav, check, license, languages: languageCount, machine, install, byline, footer };
