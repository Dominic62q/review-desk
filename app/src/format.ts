export const fmtT = (ms: number) => {
  const s = Math.max(0, ms) / 1000;
  return s < 60 ? s.toFixed(1) + 's' : `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
};

const WORDS: Record<string, string> = { deepseek: 'DeepSeek', gpt: 'GPT', kimi: 'Kimi', claude: 'Claude', glm: 'GLM', qwen: 'Qwen', minimax: 'MiniMax' };
// "opencode-go/deepseek-v4.1-flash#high" -> "DeepSeek V4.1 Flash · High"
export function modelName(id: string): string {
  const [name, variant] = (id.split('/').pop() ?? id).split('#');
  const pretty = name
    .split('-')
    .map((w) => WORDS[w.toLowerCase()] ?? (/^v?\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
  return variant ? `${pretty} · ${variant[0].toUpperCase()}${variant.slice(1)}` : pretty;
}
const PALETTE = ['#8d9cff', '#46d484', '#f0b34a', '#e08a64', '#d8d8de', '#b9c3ff', '#9fe3bd', '#ff9ec7', '#7fd4e8'];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const colorFor = (s: string) => PALETTE[hash(s) % PALETTE.length];
export function modelColor(id: string): string {
  if (/deepseek/.test(id)) return /#max/.test(id) ? '#b9c3ff' : '#7d93ff';
  return colorFor(id);
}
export const initials = (login: string) => login.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || '?';
export const ago = (ms: number) => {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
export const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });