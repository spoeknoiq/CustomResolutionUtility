import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tauriDir = join(root, 'src-tauri');
const x64ReleaseDir = join(root, 'x64', 'Release');

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const tauriConfig = JSON.parse(readFileSync(join(tauriDir, 'tauri.conf.json'), 'utf8'));
const version = pkg.version;

if (tauriConfig.version !== version) {
  console.error(
    `Version mismatch: package.json is ${version} but src-tauri/tauri.conf.json is ${tauriConfig.version}.`,
  );
  process.exit(1);
}

const releaseDir = join(root, 'release', version);
const exeName = 'CustomResolutionUtility.exe';
const setupName = `CustomResolutionUtility_${version}_x64-setup.exe`;
const msiName = `CustomResolutionUtility_${version}_x64_en-US.msi`;
const portableZipName = `CustomResolutionUtility_${version}_x64-portable.zip`;

function run(command, args, cwd, options = {}) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result;
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function requireFile(path, label) {
  if (!existsSync(path) || statSync(path).size === 0) {
    console.error(`Missing ${label}: ${path}`);
    process.exit(1);
  }
  return path;
}

// Tauri runs `npm run build` before bundling; make sure npm.cmd is reachable even
// when the caller did not add the Node.js directory to PATH.
const env = { ...process.env };
const nodeDir = dirname(process.execPath);
const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
env[pathKey] = `${nodeDir};${env[pathKey] ?? ''}`;

// Build the embedded release binary and both installers (NSIS setup and WiX MSI).
// Signing is skipped: no code-signing certificate is configured for this project.
const tauriCli = join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
requireFile(tauriCli, 'Tauri CLI');
run(
  process.execPath,
  [tauriCli, 'build', '--bundles', 'nsis,msi', '--features', 'embed', '--no-sign'],
  root,
  { env },
);

const bundleDir = join(tauriDir, 'target', 'release', 'bundle');
const builtExe = requireFile(join(tauriDir, 'target', 'release', exeName), 'release executable');
const builtSetup = requireFile(join(bundleDir, 'nsis', setupName), 'NSIS installer');
const builtMsi = requireFile(join(bundleDir, 'msi', msiName), 'MSI installer');

// Publish a clean release/<version> directory with the portable exe, the zip and both installers.
rmSync(releaseDir, { recursive: true, force: true });
mkdirSync(releaseDir, { recursive: true });

const portableExe = join(releaseDir, exeName);
copyFileSync(builtExe, portableExe);
copyFileSync(builtSetup, join(releaseDir, setupName));
copyFileSync(builtMsi, join(releaseDir, msiName));

// Keep x64/Release in sync so the usual portable entry point is the current build.
// The previous copy may still be running (the executable is locked): warn and keep
// packaging instead of failing, since release/<version> holds the authoritative copy.
mkdirSync(x64ReleaseDir, { recursive: true });
const x64ReleaseExe = join(x64ReleaseDir, exeName);
try {
  copyFileSync(builtExe, x64ReleaseExe);
} catch (error) {
  if (error && (error.code === 'EBUSY' || error.code === 'EPERM' || error.code === 'EACCES')) {
    console.warn(
      `\nWarning: could not replace ${x64ReleaseExe} (${error.code}); close the running ${exeName} and copy it manually if needed.`,
    );
  } else {
    throw error;
  }
}

// Zip only the executable, at the archive root.
const portableZip = join(releaseDir, portableZipName);
const tar = spawnSync('tar.exe', ['-a', '-c', '-f', portableZip, '-C', releaseDir, exeName], {
  cwd: releaseDir,
  stdio: 'inherit',
});
if (tar.error || tar.status !== 0) {
  rmSync(portableZip, { force: true });
  const quote = (value) => value.replace(/'/g, "''");
  run(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$ErrorActionPreference = 'Stop'; Compress-Archive -LiteralPath '${quote(portableExe)}' -DestinationPath '${quote(portableZip)}' -Force`,
    ],
    releaseDir,
  );
}
requireFile(portableZip, 'portable zip');

console.log(`\nRelease ${version} ready in ${releaseDir}:`);
for (const name of [exeName, portableZipName, setupName, msiName]) {
  const file = join(releaseDir, name);
  const size = statSync(file).size;
  console.log(`  ${name}  ${size} bytes  sha256=${sha256(file)}`);
}
