'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

// Type-only, so erased: the server-only loader never reaches this client module.
import type { SiteSettings } from '@/sanity/siteSettings'

import { useNavDrawer } from './NavDrawerContext'

/**
 * The site's masthead: her name and byline on the left; the menu (Featured, Images, Copy, Bio) on
 * the right, its last item at the right edge. Below `md` the menu collapses into a bottom sheet
 * behind a menu button: it slides up from the foot of the screen over a dimmed backdrop and is
 * only as tall as its links (2026-11; it was a full-screen overlay). The copyright, credit and the social icon links (Instagram,
 * Substack, email — moved out of the masthead 2026-11) live in `SiteFooter`.
 *
 * It replaced `SiteSidebar`, the left-hand column the site launched with. What carried over is
 * the drawer machinery, unchanged in substance.
 *
 * ## One element, two shapes, and exactly one `<h1>`
 *
 * The **panel** — the nav — is a single element in the DOM at every width: an inline row
 * from `md` up, and a fixed bottom sheet below it. Nothing is rendered conditionally on
 * width, because the server cannot know the viewport and any attempt to would be a hydration
 * mismatch rather than a layout. It also means the nav (and the `id`s inside it) exist once.
 *
 * The wordmark is outside the panel, in the masthead itself, so it is always present and always the
 * page's level-1 heading. Inside the drawer it would be `display: none` on a phone with the menu
 * closed, which takes it out of the accessibility tree and leaves the page with no `<h1>`.
 *
 * DOM order is wordmark, toggle, panel. On a phone that puts the toggle before the links it
 * opens, so tabbing from the toggle walks into the drawer; from `md` up the toggle is
 * `display: none` and the panel sits at the right edge through `justify-between`.
 *
 * ## Two Tailwind v4 traps this markup is shaped around
 *
 * **Conflicting utilities resolve by emitted-CSS order, not class-list order.** So
 * `className={isOpen ? 'fixed' : 'static'}` on one element is a coin flip rather than a toggle.
 * The panel's conditional classes are a `display` pair — `flex` against `hidden md:flex` — two
 * branches that never both apply.
 *
 * **The sheet stays rendered while closed**, so it can slide rather than pop. Closed, it is
 * `translate-y-full` (below the screen) and `invisible`; `visibility` transitions discretely and
 * holds `visible` until the slide-out ends, then takes the links out of the tab order and the
 * accessibility tree — so a closed sheet is as absent to a keyboard or screen reader as the old
 * `hidden` one was. Again one branch of classes or the other, never both.
 *
 * **The backdrop is its own element**, because the sheet no longer covers the page: a tap on the
 * dimmed page above it closes the menu, as on any bottom sheet. It is a sibling, not a wrapper,
 * so the desktop row never has a box around it.
 *
 * ## Why the nav arrives as a prop
 *
 * `SiteNav` is an async Server Component and this is a Client Component, so this file cannot
 * import it. The root layout renders `<SiteHeader nav={<SiteNav />} />` instead — the element is
 * created on the server and passed through already rendered. `title` and `byline` arrive the same
 * way, from `getSiteSettings()` in the layout. This file never touches Sanity.
 */
export function SiteHeader({ nav, title, titleSize, byline }: {
  nav: ReactNode
  title: string
  titleSize: SiteSettings['titleSize']
  byline: string
}) {
  const { isOpen, close, toggle } = useNavDrawer()
  const toggleBtn = useRef<HTMLButtonElement>(null)

  /**
   * Every effect lives here rather than in `NavDrawerContext`, because the context has three
   * consumers and an effect registered there would be registered once per consumer.
   */

  /**
   * Escape closes the drawer from anywhere and puts focus back on the toggle — otherwise Escape
   * pressed deep in the nav would drop focus to the top of a page that just became interactive.
   *
   * No focus *trap* is needed: everything outside the header is `inert` while the drawer is open
   * (see `MainColumn`), and so is the wordmark the sheet covers, so the only tabbable things left
   * are the toggle and the drawer's own links.
   */
  useEffect(() => {
    if (!isOpen) return

    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      close()
      toggleBtn.current?.focus()
    }

    /**
     * The drawer and the desktop row are the same element, so crossing `md` while the drawer is
     * open would leave `isOpen` true against a layout with no drawer — and the page would stay
     * `inert`, silently unclickable. Closing on the crossing is the fix.
     */
    const wide = window.matchMedia('(min-width: 48rem)') // Tailwind's `md`
    const onWiden = (event: MediaQueryListEvent) => {
      if (event.matches) close()
    }

    window.addEventListener('keydown', onKeydown)
    wide.addEventListener('change', onWiden)
    return () => {
      window.removeEventListener('keydown', onKeydown)
      wide.removeEventListener('change', onWiden)
    }
  }, [isOpen, close])

  /**
   * Scroll lock: `overflow-hidden` on `<html>` rather than the `position: fixed` body-lock hack,
   * which loses the scroll position on close. **The cleanup is load-bearing** — without it a lock
   * could outlive the component and leave the document permanently unscrollable.
   */
  useEffect(() => {
    if (!isOpen) return
    const root = document.documentElement
    root.classList.add('overflow-hidden')
    return () => root.classList.remove('overflow-hidden')
  }, [isOpen])

  /**
   * Navigating closes it. `usePathname` and never `useSearchParams`: this is in the root layout,
   * and `useSearchParams` there would drop every prerendered page's client tree out of its static
   * HTML.
   */
  const pathname = usePathname()
  useEffect(() => { close() }, [pathname, close])

  return (
    /*
      A masthead, not a bar: it scrolls away with the page. Nothing in the chrome is sticky, so
      nothing else subtracts a bar height — except `showcase-frame`, which opens scrolled to the
      top with the masthead above it and reads `--spacing-masthead(-md)` for that.

      Her name and the byline stack on the left; the menu sits bottom-right, over a 1px
      ink rule — the mockup's masthead. `items-baseline-last` (`align-items: last baseline`) puts
      the menu's text on the byline's baseline, so the byline and the menu read as one row; a
      bottom edge (`items-end`) would not, as the menu's underline padding lifts its text. Contents sit in the
      same `max-w-shell` + `main-column` box as `<main>`, so the rule and the page share edges.

      `print:hidden` takes the chrome out of every printed page — added for the Field Guide.
    */
    <header className="print:hidden">
      <div className="main-column mx-auto max-w-shell">
        <div className="flex items-start justify-between gap-x-8 gap-y-4.25 border-b border-hairline pt-5 pb-3.5 md:flex-wrap md:items-baseline-last md:pt-7.75 md:pb-[19px]">
          {/*
            `inert` while the drawer is open: the backdrop covers the wordmark on a phone, and a
            link under it should not take focus. The drawer only opens below `md`.
          */}
          <div className="flex min-w-0 flex-col gap-1.25" inert={isOpen}>
            {/* `data-size` is her `siteSettings.titleSize`; `type-wordmark` maps it to a size. */}
            <h1 className="type-wordmark" data-size={titleSize}>
              <Link href="/" className="text-ink transition-colors hover:text-accent">
                {title}
              </Link>
            </h1>
            {/* As she typed it — no `uppercase`; the italic is the token's. */}
            <p className="type-tagline text-muted">{byline}</p>
          </div>

          {/*
            `relative z-50` lifts the toggle above the backdrop (`z-40`), so the same button
            closes it. The masthead is not sticky, but the toggle is on screen whenever it can be
            clicked, and the scroll lock keeps it there while the drawer is open.
          */}
          <button
            ref={toggleBtn}
            type="button"
            className="relative z-50 -mr-2 mt-1 p-2 text-ink md:hidden"
            aria-expanded={isOpen}
            aria-label={isOpen ? 'Close menu' : 'Open menu'}
            aria-controls="site-nav-panel"
            onClick={() => {
              toggle()
              // Explicit, because Safari on macOS does not move focus to a button on click.
              toggleBtn.current?.focus()
            }}
          >
            <svg
              className="size-6"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              {isOpen
                ? (
                    <>
                      <path d="M5 5 19 19" />
                      <path d="M19 5 5 19" />
                    </>
                  )
                : (
                    <>
                      <path d="M3 7h18" />
                      <path d="M3 17h18" />
                    </>
                  )}
            </svg>
          </button>

          {/*
            The backdrop: below `md` only, dims the page while the sheet is open and closes it on
            a tap. `pointer-events-none` while closed so the invisible layer never eats a click;
            it fades rather than appears. `aria-hidden` — the toggle and Escape are the
            accessible ways out; this is a convenience for a thumb.
          */}
          <div
            aria-hidden="true"
            onClick={() => {
              close()
              // As Escape does: the link that had focus is about to turn invisible.
              toggleBtn.current?.focus()
            }}
            className={`fixed inset-0 z-40 bg-ink/40 transition-opacity duration-300 motion-reduce:transition-none md:hidden ${
              isOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          />

          {/*
            The panel. Below `md` a bottom sheet: pinned to the foot of the screen, full width,
            as tall as its links (capped at 85% of the screen, scrolling past that — an open
            IMAGES list can be long), a 1px ink rule on top — the radius scale is none, so no
            rounded corners. Bottom padding adds the home-indicator inset on notched phones.
            From `md` up `md:translate-none` — not `translate-y-0`: any `translate` value, zero
            included, makes the panel a stacking context, which traps the IMAGES dropdown's `z-50`
            inside it and lets <main> paint over the open dropdown (a click on a gallery then
            lands on the page and closes it). From `md` up `md:static` returns it to the masthead
            as a row, its text on the
            byline's baseline, its last item at the right edge through the masthead's
            `justify-between`.
          */}
          <div
            id="site-nav-panel"
            className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col overflow-y-auto overscroll-contain border-t border-hairline bg-canvas px-5 pt-7 pb-[calc(2rem+env(safe-area-inset-bottom))] transition-[translate,visibility] duration-300 ease-out motion-reduce:transition-none md:visible md:static md:z-auto md:max-h-none md:translate-none md:flex-row md:items-baseline-last md:gap-8 md:overflow-visible md:border-0 md:p-0 md:transition-none ${
              isOpen ? 'visible translate-y-0' : 'invisible translate-y-full'
            }`}
          >
            {nav}
          </div>
        </div>
      </div>
    </header>
  )
}
