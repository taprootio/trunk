import { CLI_BINARY_NAME } from "../constants.js";

export const ANALYTICS_REFERENCE = Object.freeze({
  title: "Visit report",
  summary: "'analytics summary' reads how many page views a site had in a period and where they came from. It changes nothing.",
  usage: `${CLI_BINARY_NAME} analytics summary [--last <days> | --month <YYYY-MM> | --from <YYYY-MM-DD> --to <YYYY-MM-DD>] [--json]`,
  details: Object.freeze([
    "Choose one period. --last is that many completed days, and the default is 30. --month is one completed calendar month. "
    + "--from and --to are the first and last day, both included. Days are UTC, today is never included, and a period is at most 3,660 days.",
    "Page views is every counted view of a page. A script on the page reports a view after the page was visible for five seconds, or when "
    + "the visitor selects a link. Visitors who block scripts and automated traffic that Taproot recognizes are not counted, and some automated traffic can "
    + "still get through. Page views is not a number of people. Daily visitors is the estimated number of "
    + "visitors on an average day. Do not add the days together or call the result people.",
    "Top pages, top sources and top countries each show 10 rows. Each source has its channel: Direct/unknown, Search, Social, AI tools, "
    + "Email, Shares, Tagged traffic, Internal navigation or Other. Direct/unknown is a page view whose source Taproot does not know. "
    + "Many AI tools and apps send no address and no tag, so their page views count there. 'Tagged link, source not known' is a "
    + "page view from a link with a tag that does not name a source Taproot can report. Internal navigation is a page view that came from another page of the site. "
    + "Shares is a page view from a link tagged for sharing: utm_medium=share, or utm_source=reader for a link that a reader shared. 'Source unspecified' is a page view "
    + "from a link that names its channel but no source Taproot can report.",
    "The change compares the page views with an earlier period and names its dates. One whole calendar month is compared with the "
    + "calendar month before it. Any other period is compared with the same number of days just before it.",
    "Top pages lists each page once under its present address, also when the page moved in the period.",
    "Read the words beside a figure before you use it. 'estimated' is a calculated figure. '28 of 30 days measured' means that "
    + "two days were not fully measured, so the total can be too low. 'unavailable' means that Taproot has no figure, which is not zero. A list that is incomplete "
    + "(detailComplete is false in the JSON) does not account for every page view, even when the total is complete.",
    "'Counting started on' and a date appear when the period starts before the day that the present count began. The figures cover the days "
    + "from that date only, and Taproot has none for the days before it. A period that ends before it is unavailable.",
    "Devices, daily visitors and the change from the period before need advanced analytics. A Root site gets the rest of the report. "
    + "Root keeps up to 30 days, so most --month reports need a higher license: analytics.period_not_kept means that the site "
    + "no longer has the first days of that period. analytics.not_in_license means that the license has no analytics.",
    "For a monthly report, run it with --month and give the figures with their notes. To choose what to write next, compare the "
    + "top pages with the top sources over 90 days, then suggest pages on the subjects that visitors already read.",
    "It needs the Content capability and a Standard site. It needs no pulled workspace. The other reports, such as campaigns "
    + "and one page's detail, are in the app. For the text of a privacy policy, use 'legal facts', which says what analytics collects.",
    "The output is plain language. With --json the result is { report: { period, countingStartedOn?, advancedAnalytics, pageViews, dailyVisitors?, "
    + "topPages, topSources, topCountries, devices?, notes } }. countingStartedOn is a UTC day, present only when the period starts before it. The compared dates are in pageViews.comparison.period and their page views in "
    + "pageViews.comparison.pageViews. A figure that is unavailable is left out. Each figure and list "
    + "has a quality and a complete field.",
  ]),
  example: Object.freeze({
    command: `${CLI_BINARY_NAME} analytics summary --month 2026-11`,
  }),
});
