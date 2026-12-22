import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

for (const candidate of [
  fileURLToPath(new URL('../../../.env.local', import.meta.url)),
  fileURLToPath(new URL('../../../.env', import.meta.url)),
  fileURLToPath(new URL('../.env.local', import.meta.url)),
  fileURLToPath(new URL('../.env', import.meta.url)),
]) {
  if (existsSync(candidate)) {
    loadEnvFile(candidate);
  }
}
