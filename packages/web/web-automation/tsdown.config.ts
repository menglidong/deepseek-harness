import type { UserConfig } from 'tsdown'
import { clientBundle } from '../../client/tsdown.client.ts'

const toolsBundle: UserConfig = {
  entry: ['lib/types/tools.js'],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  outputOptions: { codeSplitting: false },
  deps: { neverBundle: [/^@deepseek-ai\//] },
}

export default clientBundle(import.meta.dirname, ['lib/types/index.js'], {
  hostPhase: true,
  companions: [toolsBundle],
})
