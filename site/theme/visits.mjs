import { runInNewContext } from 'node:vm';

// Vercel answers this address itself on the hosts of a project whose Web Analytics are on, so no file of the build lies there: https://vercel.com/docs/analytics/quickstart
export const VISITS = '/_vercel/insights/script.js';
const HOSTS = /^((docs\.)?lawcheck\.dev|chrisdudek\.com|[\w-]+\.vercel\.app)$/;

// Vercel's script counts the page it starts on and then each one that history.pushState or the back button brings, so the documentation, which changes pages without a load, needs no call of its own.
export const countVisits = `if (${HOSTS}.test(location.hostname)) {
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  addEventListener('DOMContentLoaded', function () {
    document.head.append(Object.assign(document.createElement('script'), { src: '${VISITS}' }));
  });
}`;

const COUNTED = ['lawcheck.dev', 'docs.lawcheck.dev', 'chrisdudek.com', 'lawcheck-docs-git-main.vercel.app'];
const NOT_COUNTED = ['localhost', '127.0.0.1', 'preview.example.org', 'docs.lawcheck.dev.example.org', 'vercel.app.example.org', 'chrisdudek.com.example.org'];

// The scripts that a page adds once it is read, on a host of this name.
function addedOn(hostname, script) {
  const added = [];
  const page = {
    location: { hostname },
    document: { createElement: (tag) => ({ tag }), head: { append: (element) => added.push(element) } },
    addEventListener: (event, then) => event === 'DOMContentLoaded' && then(),
  };
  runInNewContext(script, Object.assign(page, { window: page }));
  return added.map(({ tag, src }) => `${tag} ${src}`);
}

// Every page counts its visit on the hosts that serve the two sites, and asks for nothing on any other, where the address has no answer.
export function visitProblems(html, page) {
  if (new RegExp(`<script\\b[^>]*\\bsrc="[^"]*${VISITS}`).test(html)) return [`${page} asks for ${VISITS} on every host`];
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).filter((text) => text.includes(VISITS));
  if (scripts.length !== 1) return [`${page} has ${scripts.length} scripts that count a visit, not one`];
  const wrong = (hosts, expected) => hosts.filter((host) => addedOn(host, scripts[0]).join() !== expected);
  return [
    ...wrong(COUNTED, `script ${VISITS}`).map((host) => `${page} counts no visit on ${host}`),
    ...wrong(NOT_COUNTED, '').map((host) => `${page} asks for ${VISITS} on ${host}`),
  ];
}
