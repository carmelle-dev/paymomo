import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    mtn: 'src/providers/mtn/index.ts',
    fedapay: 'src/providers/fedapay/index.ts',
  },
  format: ['esm', 'cjs'],
  target: 'node22',
  dts: true,
  // One shared copy of the error classes, so `instanceof` works across entry points.
  splitting: true,
  sourcemap: true,
  clean: true,
});
