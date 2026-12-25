import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { MainColumn } from '@/components/MainColumn'
import { NavDrawerProvider } from '@/components/NavDrawerContext'
import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { SiteNav } from '@/components/SiteNav'
import { photoRatio } from '@/lib/photo'
import type { PhotoProjection } from '@/sanity/queries/photo'
import { getSiteSettings } from '@/sanity/siteSettings'

import './globals.css'

/**
 * The title template. `template` appends " · <site name>" to whatever a page sets; `default` is
 * what renders when a page sets nothing. The site name and description are hers, from
 * `siteSettings` — so this is `generateMetadata` rather than a static `metadata` export.
 *
 * A page that should *not* get the suffix — the front page and /bio, whose own titles already
 * carry her name — sets `title: { absolute: … }`, which is the App Router spelling of the Nuxt
 * app's `titleTemplate: '%s'` override.
 *
 * Nuxt needed this at runtime because it could not serialise a function into `app.head`. Next's
 * template is a string with a `%s`-style placeholder, so it is static config and lives here.
 *
 * ## The link-preview image
 *
 * `siteSettings.shareImage` becomes `og:image` (and a large Twitter/X card) on every page — set
 * here, a page inherits it. No page sets its own `openGraph` today; one that does replaces this
 * object wholesale (Next merges metadata shallowly), so it must restate `images`.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { title, description, shareImage } = await getSiteSettings()
  return {
    title: {
      default: title,
      template: `%s · ${title}`,
    },
    description,
    ...(shareImage && {
      openGraph: { images: [ogImage(shareImage)] },
      twitter: { card: 'summary_large_image' },
    }),
  }
}

/**
 * Uncropped, like every photograph outside `CROPS`: width, format and quality only (CLAUDE.md,
 * Rule 2). The apps doing the sharing crop to their own card shapes, and the Studio field's
 * description tells her so. 1200px is the width they ask for, never more than the source.
 * `fm=jpg` rather than `auto=format`: link-preview crawlers send no reliable `Accept`, and JPEG
 * is the one format every one of them renders.
 */
function ogImage(photo: PhotoProjection) {
  const width = Math.min(1200, photo.asset.width ?? 1200)
  return {
    url: `${photo.asset.url}?w=${width}&fm=jpg&q=80`,
    width,
    height: Math.round(width / photoRatio(photo)),
    alt: photo.alt,
  }
}

/**
 * The only layout: a sticky top bar, the page, and a slim footer.
 *
 * ## The container decision lives here
 *
 * The bar spans the viewport; its contents, `<main>` and the footer each sit in the same centred
 * `max-w-shell` box with the `main-column` gutter, so the wordmark, the page and the copyright
 * share a left edge. A page owns only its vertical rhythm and — for prose — a reading measure.
 *
 * ## The server/client seam
 *
 * `NavDrawerProvider`, `SiteHeader` and `MainColumn` are Client Components; `SiteNav`,
 * `SiteFooter` and every page are Server Components. That composes because the server trees are
 * passed *through* the client ones as props (`nav`, `footer`, `children`) rather than imported by
 * them. A client module cannot import a server one; it can render one it was handed.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const { title, titleSize, byline } = await getSiteSettings()

  return (
    <html lang="en">
      <body>
        <NavDrawerProvider>
          <div className="flex min-h-dvh flex-col bg-canvas text-ink">
            <SiteHeader nav={<SiteNav />} title={title} titleSize={titleSize} byline={byline} />
            <MainColumn footer={<SiteFooter />}>{children}</MainColumn>
          </div>
        </NavDrawerProvider>
      </body>
    </html>
  )
}
