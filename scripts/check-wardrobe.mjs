// Static integration preflight only: no feature execution, database or Firebase.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dependencies = [
  ['src/storage/index.ts', 'createWardrobeRepository: CreateWardrobeRepository'],
  ['src/features/wardrobe/WardrobeScreen.tsx', 'WardrobeScreen: ComponentType<WardrobeScreenProps>'],
  ['src/features/wardrobe/preparePhoto.ts', 'preparePhoto: PreparePhoto'],
];
const missing = dependencies.filter(([path]) => !existsSync(join(root, path)));

if (missing.length) {
  console.error('BLOCKED: wardrobe integration dependencies are missing from this working tree.');
  for (const [path, contract] of missing) console.error(`MISSING ${path} — expected named export ${contract}`);
  console.error('No substitute feature was loaded. Repository conformance and browser save/reload remain pending.');
  process.exitCode = 1;
} else {
  // Compile imports and assignments against the actual feature. The probe stays
  // ignored, is never executed and is removed even when the compiler fails.
  mkdirSync(join(root, '.local'), { recursive: true });
  const scratch = mkdtempSync(join(root, '.local', 'wardrobe-contract-'));
  try {
    writeFileSync(join(scratch, 'probe.tsx'), `
import type { ComponentType } from 'react';
import type { CreateWardrobeRepository, WardrobeScreenProps, PreparePhoto, PhotoTaggingService } from '../../src/domain/index.js';
import { createWardrobeRepository } from '../../src/storage/index.js';
import { WardrobeScreen } from '../../src/features/wardrobe/WardrobeScreen.js';
import { preparePhoto } from '../../src/features/wardrobe/preparePhoto.js';
import { photoTagging } from '../../src/ai/index.js';
const repositoryFactory: CreateWardrobeRepository = createWardrobeRepository;
const screen: ComponentType<WardrobeScreenProps> = WardrobeScreen;
const preparation: PreparePhoto = preparePhoto;
const service: PhotoTaggingService = photoTagging;
void [repositoryFactory, screen, preparation, service];
`);
    writeFileSync(join(scratch, 'tsconfig.json'), JSON.stringify({
      extends: '../../tsconfig.json',
      compilerOptions: { noEmit: true },
      include: ['../../src', '../../tests', '../../docs/contracts', './probe.tsx'],
    }));
    const result = spawnSync(process.execPath, [
      join(root, 'node_modules/typescript/bin/tsc'), '--project', join(scratch, 'tsconfig.json'),
    ], { cwd: root, stdio: 'inherit' });
    if (result.status === 0) {
      console.log('PASS: actual wardrobe exports and AI injection satisfy the shared TypeScript signatures.');
      console.log('Static compatibility only. Repository conformance and browser acceptance are separate checks.');
    } else {
      console.error('BLOCKED: wardrobe contract compilation failed; resolve the diagnostics before integration.');
      process.exitCode = 1;
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
