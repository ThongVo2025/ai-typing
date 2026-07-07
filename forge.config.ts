import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

// Modules kept external in vite.main.config.ts — the Vite plugin strips
// node_modules from the package, so these (plus everything they require at
// runtime) must be copied back in by hand. The closure below is resolved
// automatically so a module's own dependency (e.g. uiohook-napi →
// node-gyp-build) can never silently go missing from the package again.
// (bufferutil/utf-8-validate are optional ws PEERS, intentionally absent —
// peers are not walked, so they stay absent.)
const EXTERNAL_SEEDS = ['koffi', 'ws', 'uiohook-napi'];

interface ExternalDep {
  name: string;
  dir: string;
}

function readPkg(dir: string): {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
} {
  return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
}

/**
 * BFS over dependencies + installed optionalDependencies of the seed modules.
 * Nested node_modules are checked first (correctness under version conflicts),
 * then the hoisted root. Uninstalled optional deps (e.g. koffi's prebuilds for
 * other platforms) are skipped; a missing SEED is a hard error.
 */
function resolveProductionClosure(rootDir: string, seeds: string[]): ExternalDep[] {
  const found = new Map<string, ExternalDep>();
  const queue: Array<{ name: string; fromDir: string }> = seeds.map((name) => ({
    name,
    fromDir: rootDir,
  }));
  while (queue.length > 0) {
    const { name, fromDir } = queue.shift() as { name: string; fromDir: string };
    if (found.has(name)) continue;
    const segs = name.split('/'); // handles @scoped/names
    const candidates = [
      path.join(fromDir, 'node_modules', ...segs),
      path.join(rootDir, 'node_modules', ...segs),
    ];
    const dir = candidates.find((c) => fs.existsSync(path.join(c, 'package.json')));
    if (!dir) {
      if (seeds.includes(name)) throw new Error(`[forge] external seed not installed: ${name}`);
      continue; // uninstalled optionalDependency
    }
    found.set(name, { name, dir });
    const pkg = readPkg(dir);
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      queue.push({ name: dep, fromDir: dir });
    }
  }
  return [...found.values()];
}

/** Runtime assets the Vite plugin's ignore filter would otherwise drop. */
const RUNTIME_ASSETS = ['tray.png', 'tray@2x.png'];

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    icon: './assets/icon',
    // Keeps the exe `ai-typing.exe` (no spaces) while productName ("AI Typing")
    // drives the display name — required because Squirrel AUMIDs must not
    // contain spaces (see app.setAppUserModelId in src/main/index.ts).
    executableName: 'ai-typing',
  },
  // These ship prebuilt N-API binaries — never rebuild them (no local toolchain needed).
  rebuildConfig: {
    ignoreModules: ['uiohook-napi', 'koffi'],
  },
  hooks: {
    packageAfterCopy: async (_config, buildPath) => {
      const closure = resolveProductionClosure(__dirname, EXTERNAL_SEEDS);
      console.log('[forge] external closure:', closure.map((d) => d.name).join(', '));
      for (const { name, dir } of closure) {
        await fs.promises.cp(dir, path.join(buildPath, 'node_modules', ...name.split('/')), {
          recursive: true,
        });
      }
      for (const asset of RUNTIME_ASSETS) {
        const src = path.join(__dirname, 'assets', asset);
        if (!fs.existsSync(src)) {
          console.warn(`[forge] WARN runtime asset missing, skipped: assets/${asset}`);
          continue;
        }
        await fs.promises.cp(src, path.join(buildPath, 'assets', asset));
      }
      // Sanity check: every copied module must resolve its declared deps from
      // inside buildPath — this is exactly the check that catches a missing
      // runtime dep like node-gyp-build before it ships as a broken installer.
      for (const { name } of closure) {
        const modDir = path.join(buildPath, 'node_modules', ...name.split('/'));
        const req = createRequire(path.join(modDir, 'noop.js'));
        for (const dep of Object.keys(readPkg(modDir).dependencies ?? {})) {
          req.resolve(dep);
        }
      }
    },
  },
  makers: [
    new MakerSquirrel({
      setupIcon: './assets/icon.ico',
      loadingGif: './assets/install-loading.gif',
    }),
    new MakerZIP({}, ['win32']),
  ],
  plugins: [
    new AutoUnpackNativesPlugin({}),
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: 'src/main/index.ts',
          config: 'vite.main.config.ts',
          target: 'main',
        },
        {
          entry: 'src/preload/overlay.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
        {
          entry: 'src/preload/settings.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.ts',
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
