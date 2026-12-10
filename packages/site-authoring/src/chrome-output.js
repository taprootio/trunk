import { describePaintDerivation } from "@taprootio/espalier/shared/theme";

export const CHROME_UNAVAILABLE_MESSAGE = "Chrome contrast was not checked because the theme report was unavailable.";

const CONTEXT_DISPLAY_LENGTH = 128;

// Shown ratios round down, so a pair 0.004 short of AA never displays as 4.50.
export function floorTo(value, places) {
  const scale = 10 ** places;
  return Math.floor(value * scale + 1e-9) / scale;
}

export function displayChromeRatio(ratio, required) {
  const shown = floorTo(ratio, 2);
  // The tolerance in floorTo can otherwise round a value just below AA up to AA.
  return ratio < required && shown >= required ? required - 0.01 : shown;
}

export function displayChromeContext(context) {
  if (context === null || context.length <= CONTEXT_DISPLAY_LENGTH) return { context };
  return {
    context: context.slice(0, CONTEXT_DISPLAY_LENGTH),
    contextTruncated: true,
    contextLength: context.length,
  };
}

function dictionary(values) {
  const items = [...new Set(values)].sort();
  return { items, indexes: new Map(items.map((item, index) => [item, index])) };
}

function identityKey({ element, foreground, background, state, kind }) {
  return JSON.stringify([element, foreground, background, state, kind]);
}

/**
 * Index the selected paint while retaining the callers' scheme, card and row order.
 *
 * A row stays `[identityIndex, ratio, required]`. A ground the paint compiler derives (Espalier describes it by id) has
 * its measured color on the card's sparse `grounds` map, keyed by row index, as an index into `chromeCatalog.groundColors`
 * (each distinct color is written once), and its explanation once in `chromeCatalog.derivations`, keyed by that id.
 * The color is per row because the identity is shared across schemes and contexts, where the same derivation resolves
 * to different colors (TR01485 F8).
 */
export function indexChromePaint(entries) {
  const identities = new Map();
  for (const cards of Object.values(entries)) {
    for (const { pairs } of cards) {
      for (const pair of pairs) identities.set(identityKey(pair), pair);
    }
  }
  const pairs = [...identities.values()];
  const elements = dictionary(pairs.map(({ element }) => element));
  const colors = dictionary(pairs.flatMap(({ foreground, background }) => [foreground, background]));
  const states = dictionary(pairs.map(({ state }) => state));
  const kinds = dictionary(pairs.map(({ kind }) => kind));
  // Sorting each dictionary makes an index stay the same or shrink when entries are removed.
  const pairKeys = dictionary(identities.keys());
  const chromeCatalog = {
    elements: elements.items,
    colors: colors.items,
    states: states.items,
    kinds: kinds.items,
    pairs: pairKeys.items.map((key) => {
      const { element, foreground, background, state, kind } = identities.get(key);
      return [
        elements.indexes.get(element),
        colors.indexes.get(foreground),
        colors.indexes.get(background),
        states.indexes.get(state),
        kinds.indexes.get(kind),
      ];
    }),
  };
  const hasDerivedGround = (pair) => pair.groundColor !== undefined && describePaintDerivation(pair.background) !== undefined;
  const groundColors = dictionary(Object.values(entries).flatMap((cards) =>
    cards.flatMap(({ pairs }) => pairs.filter(hasDerivedGround).map(({ groundColor }) => groundColor))));
  const derivations = {};
  const chrome = Object.fromEntries(Object.entries(entries).map(([scheme, cards]) => [
    scheme,
    cards.map(({ role, context, pairs }) => {
      const grounds = {};
      const rows = pairs.map((pair, row) => {
        if (hasDerivedGround(pair)) {
          grounds[row] = groundColors.indexes.get(pair.groundColor);
          derivations[pair.background] = describePaintDerivation(pair.background);
        }
        return [pairKeys.indexes.get(identityKey(pair)), displayChromeRatio(pair.ratio, pair.required), pair.required];
      });
      return {
        role,
        ...displayChromeContext(context),
        pairs: rows,
        ...(Object.keys(grounds).length === 0 ? {} : { grounds }),
      };
    }),
  ]));
  if (groundColors.items.length > 0) chromeCatalog.groundColors = groundColors.items;
  if (Object.keys(derivations).length > 0) {
    chromeCatalog.derivations = Object.fromEntries(Object.entries(derivations).sort(([left], [right]) => left < right ? -1 : 1));
  }
  return { chrome, chromeCatalog };
}

/** The measured ground of one row, with the derivation's explanation, or undefined when the row names none. */
export function decodeChromeGround(catalog, card, rowIndex) {
  const colorIndex = card.grounds?.[rowIndex];
  if (colorIndex === undefined) return undefined;
  const color = catalog.groundColors[colorIndex];
  const derivation = catalog.colors[catalog.pairs[card.pairs[rowIndex][0]][2]];
  return { derivation, explanation: catalog.derivations?.[derivation], color };
}

export function decodeChromePair(catalog, [identityIndex, ratio, required]) {
  const [element, foreground, background, state, kind] = catalog.pairs[identityIndex];
  return {
    element: catalog.elements[element],
    foreground: catalog.colors[foreground],
    background: catalog.colors[background],
    state: catalog.states[state],
    kind: catalog.kinds[kind],
    ratio,
    required,
  };
}
