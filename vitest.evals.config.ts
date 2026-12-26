import { defineConfig } from 'vitest/config';
import base from './vite.config.ts';

// Real-model evals of the operations assistant (evals/ops.eval.ts). Never in `npm test` or the pipeline:
// they call Claude and cost about $0.85 for the whole file. Run with `npm run evals:ops`.
// The base config is spread, not merged: merging joins the two `include` lists, which ran every unit test too.
export default defineConfig({ ...base, test: { ...base.test, include: ['evals/**/*.eval.ts'], testTimeout: 300_000, hookTimeout: 300_000 } });
