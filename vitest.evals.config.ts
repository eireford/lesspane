import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vite.config.ts';

// Real-model evals of the operations assistant (evals/ops.eval.ts). Never in `npm test` or the pipeline:
// they call Claude and cost about $0.15-0.30 a scenario. Run with `npm run evals:ops`.
export default mergeConfig(base, defineConfig({ test: { include: ['evals/**/*.eval.ts'], testTimeout: 300_000, hookTimeout: 300_000 } }));
