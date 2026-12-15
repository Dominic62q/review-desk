// Static SVG strings (never user data), used with v-html in Icon.vue.
const ln = (p: string) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
export const ICONS: Record<string, string> = {
  spin: `<svg class="spin" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-dasharray="22 40"/></svg>`,
  ring: ln('<circle cx="8" cy="8" r="5.6" opacity=".55"/>'),
  check: ln('<path d="M3.6 8.4l3 3 6-6.5"/>'),
  x: ln('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>'),
  search: ln('<circle cx="7" cy="7" r="4.2"/><path d="M10.3 10.3l3 3"/>'),
  file: ln('<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/>'),
  term: ln('<path d="M3 4.5L6.5 8 3 11.5M8 12h5"/>'),
  warn: ln('<circle cx="8" cy="8" r="5.8"/><path d="M8 5v3.4M8 10.8v.1"/>'),
  chev: ln('<path d="M6 4l4 4-4 4"/>'),
  branch: ln('<circle cx="4.5" cy="3.8" r="1.4"/><circle cx="4.5" cy="12.2" r="1.4"/><circle cx="11.5" cy="5.5" r="1.4"/><path d="M4.5 5.2v5.6M11.5 6.9c0 2.4-2 3-5.6 3.6"/>'),
  pr: ln('<circle cx="4.5" cy="3.8" r="1.4"/><circle cx="4.5" cy="12.2" r="1.4"/><circle cx="11.5" cy="12.2" r="1.4"/><path d="M4.5 5.2v5.6M11.5 10.8V6.5A2 2 0 009.5 4.5H7.5M8.8 3l-1.5 1.5L8.8 6"/>'),
  eye: ln('<path d="M1.8 8s2.3-4.3 6.2-4.3S14.2 8 14.2 8s-2.3 4.3-6.2 4.3S1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.9"/>'),
  inbox: ln('<path d="M2.5 9.5l1.6-5.2A1.5 1.5 0 015.5 3.3h5a1.5 1.5 0 011.4 1L13.5 9.5V12a1.2 1.2 0 01-1.2 1.2H3.7A1.2 1.2 0 012.5 12z"/><path d="M2.5 9.5h3l1 1.5h3l1-1.5h3"/>'),
  done: ln('<circle cx="8" cy="8" r="5.8"/><path d="M5.4 8.2l1.8 1.8 3.5-3.7"/>'),
  stop: ln('<rect x="4.5" y="4.5" width="7" height="7" rx="1.5"/>'),
  plus: ln('<path d="M8 3.5v9M3.5 8h9"/>'),
  minus: ln('<path d="M3.5 8h9"/>'),
  ext: ln('<path d="M9.5 3h3.5v3.5M13 3L7.5 8.5M11 9.5V13H3V5h3.5"/>'),
  refresh: ln('<path d="M13 8a5 5 0 11-1.5-3.6M13 2.8v2.7h-2.7"/>'),
  pin: ln('<path d="M6 2.5h4l-.5 4 2.5 2.5H4l2.5-2.5zM8 9v4.5"/>'),
};