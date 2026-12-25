import { cache } from 'react'

import { SITE_FALLBACK, orderNav } from '@/content/site'
import type { NavItem, NavLabels } from '@/content/site'

import { sanityFetch } from './fetch'
import type { SITE_SETTINGS_QUERY_RESULT } from '~~/sanity.types'

import type { PhotoProjection } from './queries/photo'
import { SITE_SETTINGS_QUERY } from './queries/siteSettings'

type SettingsResult = NonNullable<SITE_SETTINGS_QUERY_RESULT>

export type SiteSettings = {
  title: string
  /** How large the masthead sets her name; `type-wordmark` in globals.css owns the sizes. */
  titleSize: SettingsResult['titleSize']
  byline: string
  description: string
  navLabels: NavLabels
  /** The top-level menu items, in her order — always every one of them, see `orderNav`. */
  nav: NavItem[]
  /**
   * The photo link previews show. No fallback: with none picked (or a failed read) the page
   * carries no `og:image` and each app shows its own plain card, which is honest.
   */
  shareImage: PhotoProjection | null
}

/**
 * Her site-wide words, with the built-in copy filling any gap.
 *
 * ## The second place on the site that swallows a query error
 *
 * `SiteNav` was the only one, and this is the same argument made for the same reason: this is
 * chrome on every page, read by the root layout. Throwing here would not even reach `error.tsx`
 * — an error in the root layout bypasses it — so a Sanity outage would replace every page,
 * including /docs and the 404, with Next's bare error screen. Instead a failed read, a missing
 * `siteSettings` document and an empty field all fall back to `SITE_FALLBACK`, **field by field**,
 * and the pages that need Sanity for their actual content still throw on their own reads.
 *
 * What that costs: a failure here is silent on the page. It is not silent in the log — the
 * error is printed — but the visible symptom of a broken settings read is her old text coming
 * back, which looks like an edit that did not stick rather than an outage. Check the server log
 * before assuming the Studio lost something. The log line says which of the two it was — a
 * failed request or a missing document — because those still mean opposite things.
 *
 * `cache()` because the layout's `generateMetadata`, the layout itself and the /gallery pages all
 * ask, and one render should make one call. The fetch is in the Data Cache regardless; this
 * saves the work of asking.
 */
export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  const { data, error } = await sanityFetch(SITE_SETTINGS_QUERY)

  if (error !== null)
    console.error('siteSettings: read failed, using the built-in fallback text.', error)
  else if (data === null)
    console.error('siteSettings: no document in this dataset, using the built-in fallback text.')

  // `||` rather than `??` — an emptied field is `""` or missing, and either should fall back
  // rather than render a blank name or an empty menu item.
  const labels = data?.navLabels
  return {
    title: data?.title || SITE_FALLBACK.title,
    titleSize: data?.titleSize ?? 'medium',
    byline: data?.byline || SITE_FALLBACK.byline,
    description: data?.description || SITE_FALLBACK.description,
    navLabels: {
      start: labels?.start || SITE_FALLBACK.navLabels.start,
      galleries: labels?.galleries || SITE_FALLBACK.navLabels.galleries,
      featured: labels?.featured || SITE_FALLBACK.navLabels.featured,
      allShots: labels?.allShots || SITE_FALLBACK.navLabels.allShots,
      copy: labels?.copy || SITE_FALLBACK.navLabels.copy,
      bio: labels?.bio || SITE_FALLBACK.navLabels.bio,
    },
    // A missing or empty list is the default order, the same as a failed read.
    nav: orderNav(data?.menuOrder),
    shareImage: data?.shareImage?.asset ? data.shareImage : null,
  }
})
