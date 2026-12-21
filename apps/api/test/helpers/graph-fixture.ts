/**
 * One analyzed fixture repository shared by the read-API tests:
 *   main.ts -> chain/a -> chain/b -> chain/c
 *   main.ts -> diamond/top -> {left, right} -> bottom
 *   cycle/x -> cycle/y -> cycle/z -> cycle/x
 *   types/p <-> types/q (type-only, not a cycle)
 *   isolated.ts (no imports either way)
 */
export const GRAPH_FIXTURE_FILES: Record<string, string> = {
  'package.json': JSON.stringify(
    {
      name: 'fixture',
      main: 'dist/main.js',
      scripts: { start: 'node dist/main.js' },
      dependencies: { express: '^5.0.0' },
    },
    null,
    2,
  ),
  'README.md': '# Fixture\n\nRun `pnpm start`.\n',
  'src/main.ts':
    "import express from 'express';\nimport { a } from './chain/a';\nimport { top } from './diamond/top';\nconst app = express();\napp.get('/health', (req, res) => res.send(String(a() + top())));\n",
  'src/chain/a.ts': "import { b } from './b';\nexport const a = () => b();\n",
  'src/chain/b.ts': "import { c } from './c';\nexport const b = () => c();\n",
  'src/chain/c.ts': 'export const c = () => 1;\n',
  'src/diamond/top.ts':
    "import { left } from './left';\nimport { right } from './right';\nexport const top = () => left() + right();\n",
  'src/diamond/left.ts': "import { bottom } from './bottom';\nexport const left = () => bottom;\n",
  'src/diamond/right.ts':
    "import { bottom } from './bottom';\nexport const right = () => bottom;\n",
  'src/diamond/bottom.ts': 'export const bottom = 2;\n',
  'src/cycle/x.ts': "import { y } from './y';\nexport const x = () => y;\n",
  'src/cycle/y.ts': "import { z } from './z';\nexport const y = () => z;\n",
  'src/cycle/z.ts': "import { x } from './x';\nexport const z = () => x;\n",
  'src/types/p.ts': "import type { Q } from './q';\nexport interface P { q?: Q }\n",
  'src/types/q.ts': "import type { P } from './p';\nexport interface Q { p?: P }\n",
  'src/isolated.ts': `export const isolated = true;\n// ${'x'.repeat(300)}\n`,
  'src/special.ts': 'export const weird = "foo:bar * NEAR(a b) \\"quoted\\"";\n',
};
