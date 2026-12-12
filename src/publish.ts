/**
 * Publishing: the publish target is a seam (`Publisher`), and annals is the default.
 *
 * `annalsPublisher` publishes the site folder as ONE living document keyed by
 * `item=research-guide:<owner>/<repo>` (`annals publish --upsert`), so every rebuild
 * lands as a new version under the link the reader already has. An existing document
 * (published before this convention) is bound once with `replace`: the new version
 * carries the key, and later upserts find it. The document is always tagged `private`.
 */
import { execFileSync } from 'node:child_process';

export interface PublishRequest {
  out: string;
  repo: string;
  title: string;
  session: string;
  /** A link or id to publish over once (binds an existing document to the key). */
  replace?: string;
}
export interface Published { url: string; id?: string; created?: boolean }
export type Publisher = (req: PublishRequest) => Published;

export const upsertKey = (repo: string) => `item=research-guide:${repo}`;

export type Exec = (cmd: string, args: string[]) => string;
const exec: Exec = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' });

export function annalsArgs({ out, repo, title, session, replace }: PublishRequest): string[] {
  const key = upsertKey(repo);
  return ['publish', out, '--json', '--session', session, '--title', title, '--tags', 'research-guide,private',
    ...(replace ? ['--replace', replace, '--meta', key] : ['--upsert', key])];
}

export function annalsPublisher({ run = exec }: { run?: Exec } = {}): Publisher {
  return (req) => {
    const printed = run('annals', annalsArgs(req));
    const reply = JSON.parse(printed) as { id?: string; url: string; created?: boolean };
    return { url: reply.url, id: reply.id, created: reply.created };
  };
}
