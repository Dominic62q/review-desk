// Spots a chat turn whose model call has gone silent, so it can be retried.
// Silence only counts while the agent is mid-turn, no tool is running and no approval is waiting.
export const STALL_MS = 120_000;
export const MAX_RETRIES = 2;

type S = { running: boolean; tools: Set<string>; asks: Set<string>; last: number; retries: number };

export class Watchdog {
  private s = new Map<string, S>();
  private now: () => number;
  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private get(id: string): S {
    let v = this.s.get(id);
    if (!v) this.s.set(id, (v = { running: false, tools: new Set(), asks: new Set(), last: this.now(), retries: 0 }));
    return v;
  }

  // Feed every OpenCode event.
  see(e: { type?: string; data?: any }): void {
    const d = e?.data ?? {};
    const id: string | undefined = d.sessionID;
    if (!id || !e.type) return;
    const s = this.get(id);
    s.last = this.now();
    const t = e.type;
    if (t === 'session.execution.started') s.running = true;
    else if (/^session\.execution\.(succeeded|failed|interrupted)$/.test(t)) {
      s.running = false;
      s.tools.clear();
    } else if (t === 'session.tool.called') s.tools.add(d.id);
    else if (t === 'session.tool.success' || t === 'session.tool.failed') s.tools.delete(d.id);
    else if (t === 'permission.asked') s.asks.add(d.id);
    else if (t === 'permission.replied') s.asks.delete(d.id ?? d.requestID);
    else if (t === 'session.step.ended') s.retries = 0; // progress was made
    else if (t === 'session.deleted') this.s.delete(id);
  }

  // Sessions to retry now, and sessions that stalled too often and should just be stopped.
  check(): { retry: string[]; giveUp: string[] } {
    const retry: string[] = [];
    const giveUp: string[] = [];
    const now = this.now();
    for (const [id, s] of this.s) {
      if (!s.running || s.tools.size || s.asks.size || now - s.last < STALL_MS) continue;
      s.last = now; // don't fire twice for the same silence
      if (s.retries < MAX_RETRIES) {
        s.retries++;
        retry.push(id);
      } else giveUp.push(id);
    }
    return { retry, giveUp };
  }
}