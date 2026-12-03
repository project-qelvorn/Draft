import type { Subcommand } from '../../../src/client.js';
import { definePart } from '../../../src/define.js';

// builder を持たない SubcommandSpec だけの部品。definePart のマーカーにより、
// ローダーは警告なしでスキップし、親（admin.ts）が import して組み立てる。
export default definePart<Subcommand>({
  roles: ['admin'],
  execute: () => {},
});
