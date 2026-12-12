// Fills in the Git LFS placeholders of a checkout that has no git history to ask (a container build context): the
// theme art, sounds and videos. Each placeholder names its file's SHA-256 and size, which is all GitHub's LFS batch
// API needs; every file is checked against its SHA-256 before it replaces the placeholder.
//
//   node packages/local/docker/fetch-lfs.mjs [folder] [owner/repo]
//
// With git and git-lfs at hand, `git lfs pull` does the same. A file that is already real is left alone.
// LFS_CACHE names a folder (a build cache mount) where fetched files are kept by SHA-256, so a rebuild fetches only new ones.
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = process.argv[2] ?? process.cwd();
const repo = process.argv[3] ?? process.env.LFS_REPO ?? 'blotato/contentskills';
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`"${repo}" is not a GitHub repository name (owner/repo).`);
const SKIP = new Set(['node_modules', '.git', '.pipeline', '.pipeline-quick', '.data', '.next', 'dist']);

function placeholder(file) {
  const buffer = Buffer.alloc(400);
  const handle = openSync(file, 'r');
  const length = readSync(handle, buffer, 0, 400, 0);
  closeSync(handle);
  const text = buffer.toString('utf8', 0, length);
  if (!text.startsWith('version https://git-lfs')) return null;
  const oid = /oid sha256:([0-9a-f]{64})/.exec(text)?.[1];
  const size = Number(/\nsize (\d+)/.exec(text)?.[1]);
  return oid && Number.isFinite(size) ? { oid, size } : null;
}

const missing = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.isFile() && statSync(path).size <= 400) {
      const found = placeholder(path);
      if (found) missing.push({ file: path, ...found });
    }
  }
};
walk(root);
if (missing.length === 0) {
  console.log('No Git LFS placeholders: the media files are all here.');
  process.exit(0);
}

const sha256 = async (file) => {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
};
const cache = process.env.LFS_CACHE;
if (cache) {
  mkdirSync(cache, { recursive: true });
  for (const item of missing.splice(0)) {
    const kept = join(cache, item.oid);
    if (existsSync(kept) && (await sha256(kept)) === item.oid) copyFileSync(kept, item.file);
    else missing.push(item);
  }
  if (missing.length === 0) {
    console.log('Every media file came from the build cache.');
    process.exit(0);
  }
}
const total = missing.reduce((sum, item) => sum + item.size, 0);
console.log(`Fetching ${missing.length} media files (${Math.round(total / 1e6)} MB) from ${repo}…`);
let failed = 0;
for (let start = 0; start < missing.length; start += 100) {
  const batch = missing.slice(start, start + 100);
  const unique = [...new Map(batch.map((item) => [item.oid, { oid: item.oid, size: item.size }])).values()];
  const response = await fetch(`https://github.com/${repo}.git/info/lfs/objects/batch`, {
    method: 'POST',
    headers: { accept: 'application/vnd.git-lfs+json', 'content-type': 'application/vnd.git-lfs+json' },
    body: JSON.stringify({ operation: 'download', transfers: ['basic'], objects: unique }),
  });
  if (!response.ok) throw new Error(`GitHub's LFS service answered ${response.status} for ${repo}.`);
  const { objects } = await response.json();
  const actions = new Map(objects.map((object) => [object.oid, object.actions?.download]));
  // Up to eight files at a time.
  const queue = [...batch];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const part = `${item.file}.part`;
      try {
        const download = actions.get(item.oid);
        if (!download?.href) throw new Error('not on the LFS service');
        const body = await fetch(download.href, { headers: download.header ?? {} });
        if (!body.ok || !body.body) throw new Error(String(body.status));
        await pipeline(Readable.fromWeb(body.body), createWriteStream(part));
        if ((await sha256(part)) !== item.oid) throw new Error('checksum does not match');
        if (cache) copyFileSync(part, join(cache, item.oid));
        renameSync(part, item.file);
      } catch (error) {
        failed++;
        rmSync(part, { force: true });
        console.error(`  could not fetch ${relative(root, item.file)} (${error.message})`);
      }
    }
  }));
}
if (failed > 0) {
  console.error(`${failed} of ${missing.length} media files could not be fetched.`);
  process.exit(1);
}
console.log(`Fetched ${missing.length} media files.`);
