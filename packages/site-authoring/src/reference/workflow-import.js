import { CLI_BINARY_NAME, LIMITS } from "../constants.js";

export const IMPORT_REFERENCE = Object.freeze({
  title: "Importing a WordPress site",
  summary: "Turn a WordPress export (WXR) into a published Taproot site with the templates, dates, media and redirects preserved, and a written account of everything that could not be mapped.",
  usage: `${CLI_BINARY_NAME} pull | media upload <files...> | pages push | redirects push | nav push | deploy --staging`,
  details: Object.freeze([
    "Source: a WordPress export file (Tools > Export > All content, WXR 1.2). Read the live site only when the owner "
    + "has said you may; the export names every media URL but carries no image bytes, so downloading originals from "
    + "the old site also needs that permission. Work in a fresh workspace: 'use' the site, then 'pull'.",
    "Order of work: 1 parse the export; 2 classify every item; 3 stage media; 4 write page sources; 5 check every "
    + "source with validate and pages push --dry-run; 6 pages push; 7 nav.json and nav push; 8 redirects.json and redirects push; 9 approve, deploy "
    + "--staging, review it; 10 redirects check and delivery check --staging; 11 deploy --production; 12 delivery "
    + "check --production --url <the origin 'sites' reports as primaryDomain>. Do not promote until the account of unmapped content has been read by the owner.",
    "Classify. Published post: article (the default); recipe when it has an Ingredients list and a Steps list "
    + "(help page recipe); album when it is a gallery with little text (help page album). Published page: a free-form "
    + "page at its path, children under their parent's path. Never guess a place review: see Place reviews "
    + "below. Not imported, and always "
    + "listed: drafts, pending, private, scheduled and password-protected items; custom post types; comments; the WordPress front "
    + "page (Taproot seeds its own home page: ask the owner what belongs there).",
    "Place reviews. A post with a rating and a place becomes a place review when the place can be found: run "
    + "'places search <name and city>', and if one prediction is plainly the same place, 'places select "
    + "<googlePlaceId> <sessionToken>' gives the placeId for its front matter (rating: will-return, might-return or "
    + "wont-return, mapped from the post's own scale). When nothing matches, import it as an article and list it. A travel "
    + "or food article, or an album, about one place can carry place: <placeId> in its front matter.",
    "Paths and dates. A post's path is '<first category slug, ignoring the default Uncategorized>/<post name>' ('journal/' with no category; a post or page whose slug has no ASCII letters gets a name like post-<id>, listed), a "
    + "page's is its post name under its parents. Keep the original publication date in displayDate (the date "
    + "part of wp:post_date). Categories beyond the first, and all tags, have no Taproot equivalent (tags are "
    + "generated per page type): list them. The featured image becomes coverImage on typed pages, and the same image must also appear in the page's own content (put it at the top of the body), or the site refuses the cover; a free-form page "
    + "has none, so list it.",
    "Content. Convert the HTML to the Markdown subset. Keep body headings from h2 to h4 (deeper levels are refused, so make h5 and h6 an h4). The h1 depends on the template: an article or place review prints its title as the h1, so its body starts at h2 (a recipe and an album print their titles too; their fixed level-2 headings are set out below); a free-form page prints no title, so open its Markdown with a '# ' line holding the page title (a level-1 heading becomes the h1 when no earlier content has claimed it; see help page free-form). Decode HTML entities (&amp;, &#8217;) in titles, excerpts, menu labels and term names; WordPress stores them encoded. An image "
    + "must stand alone in its own block, so split paragraphs around images and lift images out of links; a link "
    + "to the full-size file is dropped, so list it. Tables need a header row and 2 to 12 columns, else write "
    + "a list and report it. Remove Gutenberg block comments and the more-tag marker. In a recipe, times and servings "
    + "go to front matter, text after the steps moves into the introduction with its headings dropped to level 3, and the only "
    + "level-2 headings are Ingredients and Instructions; an album's only level-2 heading is Images.",
    "Report, never silently drop. Shortcodes with no equivalent ([contact-form-7], [adsense], maps, recipe cards "
    + "whose data sits in separate records), iframes and other embeds (a YouTube, Vimeo, X/Twitter, Instagram or TikTok address becomes a plain "
    + "link), scripts, video and audio elements, inline styles, galleries (flattened to sequential images, or an "
    + "album when they are the post), links to content you did not import (keep the absolute old link), and images "
    + "on other hosts. Every item goes in the account with its page and what happened to it.",
    "Media. Save each original in the workspace's media/ directory (PNG, JPEG, GIF or WebP up to 32 MiB each; list SVG, AVIF, HEIC and oversized files, which cannot be uploaded; use the original, not "
    + "the -300x200 thumbnail WordPress also stores), then run 'media upload' once for the whole media/ directory (at most 500 "
    + "files a run). It records every file in .taproot-site-media.json and reports counts and a bounded item list; "
    + "a run that stopped partway is safe to repeat, because identical files deduplicate.",
    "Check before sending. 'validate' (no credential, no request, unless --site) checks every page source, media reference and "
    + "setting in the workspace at once and lists the refusing validators' findings in error.problems with their code and an optional field (most name a file too; an ordinary .pm.json document finding "
    + "puts its source path in a file-qualified field, as pages/post.pm.json:data.body, and a refusal that merges several files also adds file, "
    + "while a .pm.json recipe step finding carries file and a document-relative field), "
    + "and a line field for a Markdown page when the problem has a source line: every problem in a .pm.json page, "
    + "and every section decoration, background and section-owned image problem in a free-form Markdown page. Any other "
    + "Markdown problem, or a decoration or background problem in a typed page such as an article, stops that file at "
    + "its first; recipe steps report all of theirs. The JSON keeps the problems that fit its size budget (problemCount "
    + "always, and problemsTruncated: true only when some were cut; at most 5,000 are kept), and stderr lists the kept ones. "
    + "'validate --site' also reads the site's image records and reports each placed image with no default description "
    + "in imageFindings, with the 'media images describe' command to fix it. "
    + "'pages push --dry-run' then checks the pages against the live site — paths taken, templates, revisions, "
    + "videos — and sends nothing. 'plan' checks the whole workspace against the site and orders what is left "
    + "(media, pages, footer, theme, navigation); 'apply --plan <planHash>' runs exactly that plan.",
    `Navigation. A site can have several menus (header, footer): ask which is primary and list the rest. Rebuild it as nav.json after 'pages push', at most three levels deep with canonical UUID ids, ${LIMITS.navigationItems} items and 200-character titles (help nav); a label-only dropdown heading (a WordPress '#' link) is a GROUP_HEADER, and a child of an item you cannot map is listed, not promoted (page items carry the resourceId from the `
    + "manifest; a custom link is an EXTERNAL_URL item; a category or tag item has no target, so list it). "
    + "For a page or custom link with children, save its address in a same-title first leaf child with a fresh canonical UUID, "
    + "change the parent to GROUP_HEADER and clear its address, then append the original children in order. "
    + "A parent with children has no address of its own; nav push refuses it until the address is moved into a child item.",
    "Redirects. At most 2000 entries; never redirect to a page you did not push. Every imported page's old path (from its <link>) becomes a 301 to its new path, unless the two "
    + "are the same. A category archive redirects to its folder when it became one. Query-string URLs (?p=12), "
    + "feeds, tag archives, author archives and attachment pages cannot be redirect sources or have no "
    + "destination: list them and ask the owner whether each is 410 or goes to an index. A source that a live page "
    + "occupies is refused by the site.",
    "Finish with the account: counts of pages by template, media staged, redirects written, then every unmapped "
    + "item grouped by kind with examples, the questions only the owner can answer, and the verification results "
    + "(redirects check, delivery check).",
  ]),
});
