import { buildTokenPaintCatalog } from "../token-reach.js";

export function getTokenReference() {
  return {
    ...buildTokenPaintCatalog(),
    pinning: "structure drives both border and shadow, and pinning either through semanticMappings "
      + "(with its token in explicitMappingTokens at the root) colors it alone.",
  };
}
