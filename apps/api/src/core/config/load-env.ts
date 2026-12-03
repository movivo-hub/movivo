import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parse as parseDotenv } from 'dotenv';

import { type RawEnv, resolveFileSecrets, type FileSecretWarning } from './resolve-file-secrets';

export interface LoadedEnv {
  readonly env: RawEnv;
  readonly warnings: readonly FileSecretWarning[];
  readonly loadedFiles: readonly string[];
}

function candidateEnvFiles(nodeEnv: string | undefined): string[] {
  const files = ['.env'];
  if (nodeEnv) files.push(`.env.${nodeEnv}`);
  files.push('.env.local');
  return files;
}

export function loadEnv(processEnv: RawEnv = process.env, cwd: string = process.cwd()): LoadedEnv {
  const fromFiles: RawEnv = {};
  const loadedFiles: string[] = [];

  for (const file of candidateEnvFiles(processEnv.NODE_ENV)) {
    const path = resolve(cwd, file);
    if (!existsSync(path)) continue;
    Object.assign(fromFiles, parseDotenv(readFileSync(path, 'utf8')));
    loadedFiles.push(path);
  }

  const merged: RawEnv = { ...fromFiles, ...processEnv };
  const { env, warnings } = resolveFileSecrets(merged);

  return { env, warnings, loadedFiles };
}
