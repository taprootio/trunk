import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { validateAndLintThemePair } from "../src/theme-validation.js";

const defaults = JSON.parse(await readFile(new URL("./fixtures/default-site-theme.json", import.meta.url), "utf8"));
const light = defaults.light.theme;
const dark = defaults.dark.theme;
const RED = "oklch(0.6 0.2 25)";
const ORANGE = "oklch(0.6 0.2 32)";

async function statusWarnings(lightTheme, darkTheme = dark) {
  return (await validateAndLintThemePair(lightTheme, darkTheme)).warnings.filter((warning) => /^light: .*Status colors/u.test(warning));
}

function proposed(warning) {
  const match = /Nearest passing value: lightTheme\.intents\.([a-z]+) = "([^"]+)"/u.exec(warning);
  return match === null ? undefined : { family: match[1], value: match[2] };
}

test("a red and orange collision moves warning and keeps danger red", async () => {
  const collided = { ...light, intents: { danger: RED, warning: ORANGE } };
  const [warning] = await statusWarnings(collided);
  const proposal = proposed(warning);
  assert.equal(proposal?.family, "warning", warning);
  const retuned = { ...collided, intents: { ...collided.intents, [proposal.family]: proposal.value } };
  assert.deepEqual(await statusWarnings(retuned), []);
  const hue = Number(/ ([\d.]+)\)$/u.exec(proposal.value)[1]);
  assert.ok(Math.abs(hue - 32) <= 16, proposal.value);
});

test("an anchor-backed intent still gets a proposal for the family that moves", async () => {
  const collided = { ...light, anchors: { brand: RED }, intents: { danger: "anchor:brand", warning: ORANGE } };
  const [warning] = await statusWarnings(collided);
  assert.equal(proposed(warning)?.family, "warning", warning);
});

test("a collision no change within the hue bound can clear says so instead of jumping hues", async () => {
  const flat = { ...light, chroma: { ...light.chroma, actionBackground: { min: 0.1, max: 0.1 } }, intents: { danger: RED, warning: RED } };
  const [warning] = await statusWarnings(flat);
  assert.equal(proposed(warning), undefined);
  assert.match(warning, /No intents change keeps warning or danger within 16° of its hue and clears this/u);
  assert.match(warning, /action lightness stop, widen the actionBackground chroma band/u);
});

test("a context whose action collides with a status gets advice naming its action, not a root intents change", async () => {
  const withBand = (theme, band) => ({ ...theme, anchors: { ...theme.anchors, ink: "#202020" }, contexts: { ...theme.contexts, band } });
  const darkBand = withBand(dark, { action: "anchor:ink" });
  const pinned = await statusWarnings({ ...withBand(light, { action: "anchor:ink" }), intents: { warning: "#2a2a2a" } }, darkBand);
  const [contextWarning] = pinned.filter((warning) => warning.startsWith("light: contexts.band:"));
  assert.equal(proposed(contextWarning), undefined);
  assert.match(contextWarning, /Retune lightTheme\.contexts\.band\.action/u);
  // Espalier 7.7.0 no longer ends this collision with "via intents", and the CLI's advice must not be paired with it.
  assert.doesNotMatch(contextWarning, /via intents/u);

  const mapped = { semanticMappings: { actionBackground: { source: "anchor:ink", lightness: "muted" } } };
  const viaMapping = await statusWarnings(
    { ...withBand(light, mapped), intents: { warning: "#2a2a2a" } },
    withBand(dark, mapped),
  );
  const [mappingWarning] = viaMapping.filter((warning) => warning.startsWith("light: contexts.band:"));
  assert.match(mappingWarning ?? "", /Retune lightTheme\.contexts\.band\.semanticMappings\.actionBackground/u);
});

test("context action advice names the field that actually sets the color, in Espalier's precedence", async () => {
  const anchors = { ...light.anchors, ink: "#202020" };
  const darkWith = (band) => ({ ...dark, anchors: { ...dark.anchors, ink: "#202020" }, contexts: { ...dark.contexts, band } });
  const lightWith = (band, extra = {}) => ({ ...light, anchors, intents: { warning: "#2a2a2a" }, contexts: { ...light.contexts, band }, ...extra });
  const pin = { actionBackground: { source: "anchor:ink", lightness: "muted" } };
  const advice = async (lightTheme, band) => (await statusWarnings(lightTheme, darkWith(band)))
    .find((warning) => warning.startsWith("light: contexts.band:"));

  // The context's own pin beats its action role.
  const both = { action: "anchor:ink", semanticMappings: pin };
  assert.match(await advice(lightWith(both), both), /Retune lightTheme\.contexts\.band\.semanticMappings\.actionBackground/u);
});

test("a root collision a context inherits is reported once, and a context-action collision is reported on its own", async () => {
  const withBand = (theme, band) => ({ ...theme, contexts: { ...theme.contexts, band } });
  const collided = { ...light, intents: { danger: RED, warning: ORANGE } };
  const inherited = await statusWarnings(withBand(collided, {}), withBand(dark, {}));
  assert.ok(inherited.length > 0);
  assert.ok(inherited.every((warning) => !warning.startsWith("light: contexts.band:")), inherited.join("\n"));
  assert.match(inherited[0], /Nearest passing value: lightTheme\.intents\.warning/u);

  const ink = { ...light.anchors, ink: "#202020" };
  const darkInk = { ...dark.anchors, ink: "#202020" };
  const own = await statusWarnings(
    withBand({ ...light, anchors: ink, intents: { warning: "#2a2a2a" } }, { action: "anchor:ink" }),
    withBand({ ...dark, anchors: darkInk }, { action: "anchor:ink" }),
  );
  const [contextWarning] = own.filter((warning) => warning.startsWith("light: contexts.band:"));
  assert.ok(contextWarning, own.join("\n"));
  assert.match(contextWarning, /"action"/u);
  assert.match(contextWarning, /Retune lightTheme\.contexts\.band\.action/u);
  assert.doesNotMatch(contextWarning, /via intents/u);
});
