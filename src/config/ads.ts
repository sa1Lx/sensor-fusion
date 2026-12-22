// Central advertising configuration. Advertising is off.
//
// While `enabled` is false nothing is loaded, no markup is emitted and no space
// is reserved. Read docs/monetisation.md before changing anything here.

export type AdPlacement = 'in-article' | 'lesson-end' | 'rail'

interface AdUnit {
  /** Ad unit id issued by AdSense for this placement. */
  slot: string
  /** Space reserved before the ad loads, so the page does not shift. */
  minHeight: { mobile: number; desktop: number }
  /** AdSense format hint for the unit. */
  format: 'auto' | 'vertical'
}

export const ads = {
  enabled: false,
  /** AdSense publisher id, for example "ca-pub-" followed by 16 digits. Leave empty until approved. */
  client: '',
  /**
   * Emits <meta name="google-adsense-account"> for site verification when a publisher id is set
   * here. It can be used on its own, before `enabled` is switched on.
   */
  verification: '',
  /** Visible label above every unit. AdSense accepts "Advertisements" or "Sponsored Links" only. */
  label: 'Advertisements',
  /**
   * Hold the ad script until a consent platform reports a decision. See the loader in
   * src/layouts/Base.astro: it waits for a `fusion:consent` event with `detail.ads === true`.
   */
  requireConsent: true,
  units: {
    /** Between major sections of a lesson, where the Markdown has a line that says {{ad}}. */
    'in-article': { slot: '', minHeight: { mobile: 280, desktop: 250 }, format: 'auto' },
    /** After the self-assessment, before the completion control. */
    'lesson-end': { slot: '', minHeight: { mobile: 280, desktop: 250 }, format: 'auto' },
    /** Beside the reading column on wide desktop screens only. */
    rail: { slot: '', minHeight: { mobile: 0, desktop: 600 }, format: 'vertical' }
  } satisfies Record<AdPlacement, AdUnit>
}

/** A unit renders only when advertising is on and both ids are present. */
export const adReady = (placement: AdPlacement) =>
  ads.enabled && Boolean(ads.client) && Boolean(ads.units[placement].slot)

/** Markup for one unit, or an empty string while advertising is off. */
export function adSlot(placement: AdPlacement): string {
  if (!adReady(placement)) return ''
  const unit = ads.units[placement]
  const responsive = unit.format === 'auto' ? ' data-full-width-responsive="true"' : ''
  return `<aside class="ad ad-${placement}" aria-label="${ads.label}" style="--ad-mobile:${unit.minHeight.mobile}px;--ad-desktop:${unit.minHeight.desktop}px">
    <div class="ad-box"><span class="ad-label">${ads.label}</span>
    <ins class="adsbygoogle" data-ad-client="${ads.client}" data-ad-slot="${unit.slot}" data-ad-format="${unit.format}"${responsive}></ins></div>
  </aside>`
}
