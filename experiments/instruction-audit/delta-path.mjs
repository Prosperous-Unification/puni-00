/** OpenSpec deltas sit directly in a change's specs directory. Capability names may span directories. */
export function deltaCapability(path) {
  return /^openspec\/changes\/(?!archive\/)[^/]+\/specs\/([^/]+(?:\/[^/]+)*)\/spec\.md$/.exec(
    path,
  )?.[1];
}
