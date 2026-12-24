import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tauriDir = join(root, 'src-tauri');
const releaseDir = join(root, 'x64', 'Release');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(command, args, cwd) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: command === npm && process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(npm, ['run', 'build'], root);
run('cargo', ['build', '--release', '--features', 'embed', '--bin', 'CustomResolutionUtility', '--offline'], tauriDir);

mkdirSync(releaseDir, { recursive: true });
const name = 'CustomResolutionUtility.exe';
const source = join(tauriDir, 'target', 'release', name);
const target = join(releaseDir, name);
if (!existsSync(source)) {
  console.error(`Missing build output: ${source}`);
  process.exit(1);
}
copyFileSync(source, target);
console.log(`copied ${name} -> ${target} (${statSync(target).size} bytes)`);
