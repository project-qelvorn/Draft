import type { AutocompleteContext } from '../../../../src/context.js';

export default async function autocompleteFolder(
  ctx: AutocompleteContext,
  next: () => Promise<void>,
) {
  ctx.state.folderAutocomplete = true;
  await next();
}
