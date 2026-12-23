# Advertising and analytics

Advertising is off. The site contains no advertising script, publisher id, ad unit id, analytics or tracker, and no `ads.txt` or privacy policy. Nothing has been applied for or switched on.

This document explains what is prepared and what the owner has to do before switching it on. The Google rules quoted here were read on 22 December 2026. They change, so read the linked pages again before applying. This is not legal advice.

## What is prepared

| File | Role |
| --- | --- |
| `src/config/ads.ts` | The only switch. Holds the publisher id, the unit ids, the label and the reserved sizes |
| `src/components/AdSlot.astro` | Renders one unit, or nothing while advertising is off |
| `src/layouts/Base.astro` | Emits the loader on lesson pages only, and only when advertising is on |
| `src/styles/chrome.css` | Reserves the height of each unit so that the page does not shift when it loads |
| `src/layouts/Page.astro` | Layout for a plain page such as a privacy page |

While `enabled` is `false`, a page contains no advertising markup, loads nothing and reserves no space. A unit test and a browser check assert this on every run of `npm test`.

## Placements

| Placement | Position | Reserved space |
| --- | --- | --- |
| `in-article` | Where a lesson's Markdown has a line that says `{{ad}}` | 280 px high on phones, 250 px on wider screens |
| `lesson-end` | After the self-assessment, above the completion control | Same |
| `rail` | Beside the reading column, on screens at least 1500 px wide | 160 px wide and 600 px high. 300 px wide from 1820 px |

Rules for this site:

- The homepage and the 404 page have no units and never load the advertising script. Nothing sits over or beside the 3D sensor, the scroll scenes or the drift experiment.
- Put `{{ad}}` only between two major sections, with ordinary text above and below it.
- Keep units out of derivations, out of the numbered steps of an experiment and out of worked examples.
- Keep units away from buttons, navigation, sliders, video players and interactive figures.
- Keep the label. `label` accepts `Advertisements` or `Sponsored Links` only.
- Leave Auto ads off for the site in the AdSense account. Auto ads let Google choose positions on every page, which would break the rules above.

The last three rules follow Google's [ad placement policies](https://support.google.com/adsense/answer/1346295). That page allows only the two labels named above. It also asks publishers to be careful when placing links, play buttons, download buttons, navigation buttons, game windows, video players and drop-down menus near ads, and it treats a layout that causes accidental clicks as a violation even when it is unintended. Auto ads are described on [About Auto ads](https://support.google.com/adsense/answer/9261805).

## Before applying

1. **A domain of your own.** Google reads `ads.txt` from the root of a site, for example `example.org/ads.txt`. Under `sa1lx.github.io/sensor-fusion/` the root belongs to another site. See [deployment.md](deployment.md) for the move to a custom domain. Check the [eligibility requirements](https://support.google.com/adsense/answer/9724) and the [AdSense Program policies](https://support.google.com/adsense/answer/48182) as well.
2. **A privacy page.** Google's [required content](https://support.google.com/adsense/answer/1348695) page lists what a privacy policy should disclose: that third-party vendors, including Google, use cookies to serve ads based on earlier visits, that Google's advertising cookies let it and its partners serve ads based on visits to this and other sites, and that visitors can opt out of personalised advertising in Ads Settings. It gives no wording to copy. The text has to be written by the owner for this site. It should also cover what the site does today. The theme, the sidebar state, the lesson opened last, checklist answers and completion marks are kept in the browser's local storage and are not sent anywhere. Playing a lesson video loads the player from `youtube-nocookie.com`.
3. **Consent.** For personalised ads shown to visitors in the European Economic Area, the United Kingdom and Switzerland, Google requires a [consent management platform that it has certified](https://support.google.com/adsense/answer/13554116). Its [EU user consent policy](https://www.google.com/about/company/user-consent-policy/) describes the duties behind that rule. Choose a platform before switching advertising on.

## Add the privacy page

Create `src/pages/privacy.astro`:

```astro
---
import Page from '../layouts/Page.astro'
---
<Page title="Privacy" description="What this site stores in the browser and what it sends to other services." path="privacy/">
  <h2>What this site stores</h2>
  <p>Your own text.</p>
</Page>
```

Then set `privacy: 'privacy/'` in `src/config/site.ts`. The footer of every page links to it and the sitemap lists it.

## Switch advertising on

1. Apply for AdSense with the custom domain. Google's [Connect your site to AdSense](https://support.google.com/adsense/answer/7584263) page offers three ways to verify a site: the AdSense code snippet, the ads.txt code snippet and a meta tag. For the meta tag, put the publisher id into `verification` in `src/config/ads.ts`. Every page then carries `<meta name="google-adsense-account">` in its head. This works while `enabled` is still `false`.
2. Publish `ads.txt`. In AdSense open **Sites**, select the site, choose the ads.txt snippet and copy it, as the [ads.txt guide](https://support.google.com/adsense/answer/12171612) describes. Save the copied line unchanged as `public/ads.txt`. The build places it at the root of the site.
3. Publish the privacy page.
4. Add the consent platform's script to the head in `src/layouts/Base.astro`. When a visitor has agreed to advertising, it has to run

   ```js
   document.dispatchEvent(new CustomEvent('fusion:consent', { detail: { ads: true } }))
   ```

   The loader waits for that event. Without it no advertising script is requested. Set `requireConsent` to `false` only after establishing that no consent step is needed for the site's visitors.
5. In AdSense, create one display ad unit for each placement you want. Copy each unit id into `slot` under `units`, put the publisher id into `client` and set `enabled` to `true`. A placement with an empty `slot` stays empty.
6. Add `{{ad}}` lines to lessons where the rules above allow it.
7. Update the tests that assert advertising is off: `advertising stays off until it is configured` in `tests/unit.test.mjs` and the check for ad markup in `tests/browser/static.mjs`. Replace them with checks for the placements you chose, then run `npm test`.
8. Preview at 390, 1440 and 1920 pixels. Check that no unit touches the completion control, the footer or a figure, and that the page does not jump when a unit loads.

The loader was exercised once during development with placeholder ids and all outside requests blocked. It requested nothing before the consent event, requested the script once after it, filled each unit once, and stayed silent on the homepage and the 404 page.

## Analytics

No analytics is installed. To add one later, load it the same way as the advertising script: only after the consent platform reports agreement, for example with `detail: { analytics: true }` on the same event. Describe it in the privacy page first.

## Official pages

- [AdSense Program policies](https://support.google.com/adsense/answer/48182)
- [Eligibility requirements for AdSense](https://support.google.com/adsense/answer/9724)
- [Connect your site to AdSense](https://support.google.com/adsense/answer/7584263)
- [Ads.txt guide](https://support.google.com/adsense/answer/12171612)
- [Required content](https://support.google.com/adsense/answer/1348695)
- [Consent management platform requirements](https://support.google.com/adsense/answer/13554116)
- [EU user consent policy](https://www.google.com/about/company/user-consent-policy/)
- [Ad placement policies](https://support.google.com/adsense/answer/1346295)
- [About Auto ads](https://support.google.com/adsense/answer/9261805)
- [Google Publisher Policies](https://support.google.com/publisherpolicies/answer/10502938)
