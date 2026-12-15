import { execFile } from 'node:child_process';

export type RunOptions = { cwd?: string; input?: string };

// Runs a program without a shell, so nothing from a PR can be interpreted as a command.
export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      cmd,
      args,
      {
        cwd: opts.cwd,
        maxBuffer: 256 * 1024 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' },
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message).trim().split('\n').slice(-6).join('\n');
          reject(new Error(`${cmd} ${args.slice(0, 3).join(' ')} failed: ${msg}`));
        } else resolve(stdout);
      },
    );
    if (opts.input != null) child.stdin?.end(opts.input);
  });
}