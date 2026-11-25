function fact(name, value, where, source) {
  return Object.freeze({ name, value, where, source });
}

const structuredPageTitleMargins = {
  above: "0",
  belowWithoutMetadata: "0.7em",
  metadataGap: { factor: 0.9, token: "--esp-size-small", scaledBy: "blockSpacing" },
};

export const APPEARANCE_FIXED_VALUES = Object.freeze([
  fact(
    "header.logoHeight",
    {
      barBase: { factor: 4.5, token: "--esp-size-small" },
      brandLogoSize: { standard: 0.72, large: 0.85, full: 1 },
    },
    "The expanded limit multiplies the bar base by headerHeightMultiplier and the brandLogoSize factor. A fixed header "
      + "shrinks toward headerMinHeightMultiplier on scroll. Set --esp-header-brand-logo-max-width in theme componentProperties "
      + "to change the width cap for regular and compact artwork. With the default 12rem cap, a 5:1 logo renders at most "
      + "2.4rem (about 38px) tall at rest. brandHoverGrow enlarges the painted brand on hover.",
    "esp-header --esp-header-brand-logo-size and Taproot header settings",
  ),
  fact(
    "blockFlow.outsideFlowContainers",
    { above: "--esp-size-small-to-normal", below: "--esp-size-tiny-to-small", structuredPageTitle: structuredPageTitleMargins },
    "The fallback for plain h1–h5 headings outside a flow. Article, album, place review and recipe page titles "
      + "have no top margin. The title-to-metadata and byline-to-tags gaps both use 0.9 × --esp-size-small, "
      + "scaled by Block spacing. headingH1SpaceAfter can set the title-to-metadata gap in rem. "
      + "A title with no metadata keeps a 0.7em bottom margin. Recipe card headings, the footer aside, the legal title, legal "
      + "Contents and Summary of changes headings, and banners set their own margins.",
    "esp-root and Taproot page styles",
  ),
]);

const underline = Object.freeze({ rest: "underline", hover: "underline" });
const auto = Object.freeze({ rest: "auto", hover: "auto" });

export const FOOTER_LINK_DEFAULTS = Object.freeze({
  column: { decoration: underline, offset: { rest: "0.18em", hover: "0.18em" }, thickness: auto },
  bottom: { decoration: underline, offset: auto, thickness: auto },
  brand: { decoration: { rest: "none", hover: "underline" }, offset: { rest: "auto", hover: "0.18em" }, thickness: auto },
  asideCta: { decoration: underline, offset: auto, thickness: auto },
  asideRichText: { decoration: underline, offset: auto, thickness: auto },
  bottomRichText: { decoration: underline, offset: auto, thickness: auto },
  social: { decoration: { rest: "underline", hover: "none" }, offset: auto, thickness: auto },
});

export const FOOTER_FIXED_VALUES = Object.freeze([
  fact(
    "footer.layoutBreakpoints",
    { wide: "above 64rem (1024px)", brandRow: "above 48rem (768px) through 64rem (1024px)", stacked: "48rem (768px) or less" },
    "The footer content-box width selects the layout. A 768px viewport stacks.",
    "esp-footer container query",
  ),
  fact(
    "footer.linkWeights",
    { column: "700", bottom: "700", brand: "400", asideCta: "400", asideCtaBoldLink: "700", asideRichText: "700", bottomRichText: "700", social: "400" },
    "Weights in a newly created site's theme. Unclassed links use bold. In asideCtaStyle, link uses the body weight and "
      + "bold-link uses bold. Social links use the body weight. The configured brand uses the brand weight, with heading weight as its CSS fallback.",
    "esp-root, esp-footer and Taproot's aside action",
  ),
]);

export function formatFixedValues(fixedValues) {
  if (!fixedValues?.length) return "";
  return "\n\nFixed values\n" + fixedValues.map(({ name, value, where, source }) => {
    const display = typeof value === "string" ? value : JSON.stringify(value);
    return `  ${name} — ${display}\n    ${where}\n    Source: ${source}`;
  }).join("\n") + "\n";
}
