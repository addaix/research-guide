import { defineConfig } from 'vitest/config';

// The build tests make a git repo and render a site each: allow for a loaded CI runner.
export default defineConfig({ test: { testTimeout: 30_000 } });
