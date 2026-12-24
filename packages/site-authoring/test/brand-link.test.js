import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { resolveFooterLogoPairs } from "../src/_shared/footer-branding.js";
import { resolveHeaderLogoPairs } from "../src/_shared/header-presentation.js";
import { buildChromeInput } from "../src/chrome-input.js";
import { footerFitInputFromSettings } from "../src/footer-brand-inputs.js";
import { projectFooterSettingsForWorkspace } from "../src/footer-contract.js";
import { logoInputsFromSettings } from "../src/logo-inputs.js";

const { cases } = JSON.parse(await readFile(new URL("./fixtures/_shared/brand-link-cases.json", import.meta.url), "utf8"));
const IMAGE_IDS = {
  "site-light.png": "11111111-1111-4111-8111-111111111111",
  "site-dark.png": "22222222-2222-4222-8222-222222222222",
  "footer-dark.png": "33333333-3333-4333-8333-333333333333",
};
const imageId = (name) => IMAGE_IDS[name] ?? "";
const shownIds = (pair) => ({ light: pair.light.url, dark: pair.dark.url });
const expectedIds = (shown) => ({ light: imageId(shown.light), dark: imageId(shown.dark) });

for (const vector of cases) {
  test(`CLI brand link checks: ${vector.name}`, () => {
    const style = { lightLogoId: imageId(vector.site.light), darkLogoId: imageId(vector.site.dark) };
    const header = { brandText: vector.brandText };
    const footerSettings = projectFooterSettingsForWorkspace({
      enabled: true,
      showBrand: vector.footer.showBrand ?? true,
      light: { logoId: imageId(vector.footer.light) },
      dark: { logoId: imageId(vector.footer.dark) },
    });
    const { paintSurfaces } = buildChromeInput({
      appearance: { style, header, publishing: {} },
      resources: { footerSettings, navigation: { navItems: [] } },
    });
    const painted = (role) => {
      const { features } = paintSurfaces.find((surface) => surface.role === role);
      return Object.fromEntries(["light", "dark"].map((scheme) => [scheme, {
        text: features[scheme].flags.includes("brandText"),
        link: features[scheme].flags.includes("brandLink"),
      }]));
    };
    const expectedPaint = (link, shown) => Object.fromEntries(["light", "dark"].map((scheme) => [scheme, {
      text: Boolean(link?.text),
      link: Boolean(link && (link.text || shown[scheme])),
    }]));

    assert.deepEqual(painted("header"), expectedPaint(vector.header.link, vector.header.shown));
    assert.deepEqual(painted("footer"), expectedPaint(vector.footerResult.link, vector.footerResult.shown));

    const input = logoInputsFromSettings(style, footerSettings);
    assert.deepEqual(shownIds(resolveHeaderLogoPairs(input)), expectedIds(vector.header.shown));
    if (footerSettings.showBrand) {
      assert.deepEqual(shownIds(resolveFooterLogoPairs(input)), expectedIds(vector.footerResult.shown));
    }

    const { brand } = footerFitInputFromSettings(header, style, footerSettings);
    const { link, shown } = vector.footerResult;
    assert.deepEqual(
      brand && { text: brand.text, hasLogo: brand.hasLogo },
      link === null ? undefined : { text: link.text, hasLogo: Boolean(shown.light || shown.dark) },
    );
  });
}
