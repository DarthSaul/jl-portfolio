'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { GalleryGrid } from '@/components/presets/GalleryGrid'
import { readTags } from '@/lib/showcase'
import type { PhotoProjection } from '@/sanity/queries/photo'
import type { TagOption } from '@/sanity/queries/allShots'

import { FilterBar } from './FilterBar'
import { PhotoLink } from './PhotoLink'
import { PhotoShowcase } from './PhotoShowcase'
import { useShowcase } from './useShowcase'

/** What is on screen: one selection's photographs so far, and how many it holds in all. */
type Loaded = { key: string, tags: string[], photos: PhotoProjection[], total: number }

/**
 * A selection as one comparable string. JSON rather than a join, so the single slug `a,b` (a
 * visitor can type any `?tag=`) is not the same key as the two tags `a` and `b`.
 */
const keyOf = (tags: string[]) => JSON.stringify(tags)

/** How much of a selection the address can hold: exactly one tag, or nothing. See `writeAddress`. */
const addressable = (tags: string[]) => (tags.length === 1 ? tags : [])

/**
 * One slice of a selection from `/api/photos`, with the selection's total.
 *
 * Throws on anything but a well-formed answer. The route answers a failed Sanity read with `[]`
 * and **no** `X-Total-Count`, so a missing header is a failure here and never "no photographs".
 */
async function fetchPage(tags: string[], offset: number): Promise<{ photos: PhotoProjection[], total: number }> {
  const params = new URLSearchParams()
  for (const tag of tags) params.append('tag', tag)
  params.set('offset', String(offset))

  const response = await fetch(`/api/photos?${params.toString()}`)
  const total = Number.parseInt(response.headers.get('X-Total-Count') ?? '', 10)
  if (!response.ok || !Number.isFinite(total)) throw new Error(`/api/photos responded ${response.status}`)

  return { photos: (await response.json()) as PhotoProjection[], total }
}

/**
 * Put the selection in the address, as far as it goes there: exactly one tag is `?tag=`, anything
 * else is no `tag` at all. `photo` is dropped, so choosing a tag from inside the showcase closes
 * it — unless `keepPhoto`, for the rollback after a failed request, which must not close a
 * photograph the visitor opened while that request was out.
 *
 * `replaceState`, for `useShowcase`'s reason — Next follows it and no request is made — and so a
 * run of chip clicks is not a run of history entries.
 */
function writeAddress(tags: string[], keepPhoto = false) {
  const params = new URLSearchParams(window.location.search)
  if (!keepPhoto) params.delete('photo')
  params.delete('tag')
  for (const tag of addressable(tags)) params.set('tag', tag)

  const query = params.toString()
  window.history.replaceState(null, '', query ? `${window.location.pathname}?${query}` : window.location.pathname)
}

/**
 * /gallery/all — every photograph she has uploaded, minus the ones she has hidden.
 *
 * The client half. The page above owns `searchParams`, the first page, the tag list and the
 * deep-link lookup; this owns everything that needs a browser: paging, the observer, and the
 * showcase.
 *
 * ## Paging, and what infinite scroll costs
 *
 * Photographs load as you reach the bottom. That was chosen over numbered pages knowing the three
 * things it gives up, and two of them are dealt with here:
 *
 * - **Reaching the end of the page.** Infinite scroll strands whatever sits below it, which here
 *   is the footer — copyright, credit and the social icon links. Accepted: the menu is in the
 *   masthead, and the social links are on every other page's footer; nothing here is something a
 *   visitor can reach only from this page.
 * - **Announcing that content appeared.** A `role="status"` region reports the running count, so a
 *   screen reader hears "Showing 48 of 187 photos" instead of nothing. The Load more button below
 *   it is not decoration either: `IntersectionObserver` only fires on scroll, and a keyboard user
 *   tabbing through the grid never triggers it. The button is how they page.
 * - **The URL no longer describes the view, and that one stands.** A single tag is in the query
 *   string and is shareable; a mix of tags and how far you scrolled are not, so a refresh returns
 *   you to the first batch. Recording depth in the URL was considered and dropped: restoring it means fetching every
 *   photo up to that point in one request, which is the cost this page exists to avoid.
 *
 * ## What keeps ~200 photographs cheap
 *
 * The document count is not the expensive part — the LQIP is. Every projected photo carries a
 * base64 placeholder of roughly a kilobyte, so the whole set is ~200 kB of JSON before a single
 * image is requested. So: one page of documents per request via a GROQ slice; the paging endpoint
 * fetches only the new slice and this appends, rather than re-fetching from zero; the grid runs
 * `compact`, which halves the requested pixel width per tile; and `SanityPhoto` already lazy-loads
 * everything below the fold and paints the LQIP while it waits.
 */
export function AllShotsView({
  initialPhotos,
  total,
  tagsInUse,
  activeTags,
  deepLinked,
  siteTitle,
}: {
  /** For the showcase's tab title. See `PhotoShowcase`. */
  siteTitle: string
  initialPhotos: PhotoProjection[]
  total: number
  tagsInUse: TagOption[]
  activeTags: string[]
  /** A photograph named by `?photo=` that is not in the first page. Resolved on the server. */
  deepLinked: PhotoProjection | null
}) {
  /**
   * The filter, and the photographs on screen — two states, because one can be ahead of the other.
   *
   * `selected` is what the chips say and changes on the click. `loaded` is what the grid shows and
   * changes when that selection's first page arrives; until then the previous photographs stay up
   * rather than the page emptying and refilling.
   *
   * The server's render is where both start, and where both return whenever a new one arrives — a
   * real navigation here, such as the menu's link or Back from another page. `initialPhotos` is a
   * new array exactly then, so its identity is the signal. A chip click and a `?photo=` change are
   * `replaceState`/`pushState`, reach no server, and leave both states alone: that is what keeps a
   * mix of tags selected while a photograph is opened and closed.
   */
  const [served, setServed] = useState(initialPhotos)
  const [selected, setSelected] = useState(activeTags)
  /** The server's selection as a key. */
  const filterKey = keyOf(activeTags)
  const [loaded, setLoaded] = useState<Loaded>({ key: filterKey, tags: activeTags, photos: initialPhotos, total })

  if (served !== initialPhotos) {
    setServed(initialPhotos)
    setSelected(activeTags)
    setLoaded({ key: filterKey, tags: activeTags, photos: initialPhotos, total })
  }

  const selectedKey = keyOf(selected)
  const { photos } = loaded
  const hasMore = photos.length < loaded.total
  /** True while the chips are ahead of the grid. */
  const filtering = selectedKey !== loaded.key

  /**
   * Which filter request is the current one. Every selection change takes the next number, and a
   * response is used only if its number is still the latest — so of two requests for the *same*
   * selection, only the later one lands, and an earlier one cannot arrive afterwards and replace
   * what "load more" has appended since.
   *
   * The cleanup advances it too, so nothing in flight survives a new server render or the view
   * going away: a request that outlives the view must not touch state, and above all must not
   * rewrite the address of whatever page came next.
   */
  const generation = useRef(0)
  useEffect(() => () => {
    generation.current += 1
  }, [initialPhotos])

  /** Read when a response lands or history moves, not when the callback was made. */
  const selectedRef = useRef(selected)
  const loadedRef = useRef(loaded)
  useEffect(() => {
    selectedRef.current = selected
    loadedRef.current = loaded
  })

  /**
   * Show a selection: the chips at once, the photographs when they arrive.
   *
   * Resolves `false` only when its request failed while still the current one. The chips are put
   * back here; the address is the caller's, because only a caller that wrote it should undo it.
   */
  const show = useCallback(async (next: string[]): Promise<boolean> => {
    const key = keyOf(next)
    const mine = generation.current += 1
    const current = () => generation.current === mine
    setSelected(next)

    // Already on screen — a selection changed and changed back before anything else arrived.
    // Fetching its first page again would replace the list and drop what "load more" appended.
    if (loadedRef.current.key === key) return true

    // The server already sent this one.
    if (key === filterKey) {
      setLoaded({ key, tags: next, photos: initialPhotos, total })
      return true
    }

    try {
      const page = await fetchPage(next, 0)
      if (current()) setLoaded({ key, tags: next, photos: page.photos, total: page.total })
      return true
    }
    catch {
      // Put the chips back to what the grid is showing. The alternative — an empty grid, or chips
      // that disagree with the photographs — says something untrue about what is on screen.
      if (!current()) return true
      setSelected(loadedRef.current.tags)
      return false
    }
  }, [filterKey, initialPhotos, total])

  /**
   * What a chip does: the address first, then the photographs. If they do not arrive, the address
   * goes back with the chips — keeping `photo`, which may have been opened since.
   */
  const select = useCallback((next: string[]) => {
    writeAddress(next)
    void show(next).then((ok) => {
      if (!ok) writeAddress(loadedRef.current.tags, true)
    })
  }, [show])

  /**
   * Believe the address over the state when they disagree, on mount and on Back/Forward.
   *
   * Every change made here writes the address itself, so they disagree only when history moved:
   *
   * - **On mount**, after Back from another page. Next restores the render it cached for this
   *   entry, and `writeAddress` may have changed the entry's address since — the address says
   *   `?tag=life` over an unfiltered page, or the reverse.
   * - **On `popstate` within the page.** Open a photograph, choose a tag from the showcase, press
   *   Back: the entry underneath still has the address from before the tag.
   *
   * The address is what a refresh or a shared link would show, so the page is brought to it. Only
   * the part an address can hold is compared, which is what leaves a mix of tags alone while a
   * photograph is opened and closed: the address says "no tag" before and after.
   *
   * If that fetch fails, the chips go back and **the address is left as history had it**: this
   * did not write it, and overwriting the entry would lose the filter a reload could still recover.
   */
  useEffect(() => {
    const home = window.location.pathname

    const reconcile = () => {
      // `popstate` also fires on the way out to another page.
      if (window.location.pathname !== home) return
      const inAddress = addressable(readTags(new URLSearchParams(window.location.search).getAll('tag')))
      if (keyOf(inAddress) !== keyOf(addressable(selectedRef.current))) void show(inAddress)
    }

    reconcile()
    window.addEventListener('popstate', reconcile)
    return () => window.removeEventListener('popstate', reconcile)
  }, [show])

  /** Sorted, so the same mix is the same key whatever order it was ticked in. */
  const toggle = useCallback((slug: string) => {
    select(selected.includes(slug) ? selected.filter(tag => tag !== slug) : [...selected, slug].sort())
  }, [select, selected])

  const clear = useCallback(() => select([]), [select])

  const [loading, setLoading] = useState(false)

  const loadMore = useCallback(async () => {
    // `hasMore` and `loading` are both load-bearing: the observer fires repeatedly while the
    // sentinel is in view, and without the guard a single scroll would launch several overlapping
    // requests for the same slice.
    if (loading || !hasMore) return
    setLoading(true)

    try {
      const base = photos
      const next = await fetchPage(loaded.tags, base.length)

      /*
        Checked at commit time against the state itself: a response is appended only to the very
        list it was asked for, by identity. A selection reloaded in the meantime is a different
        array even at the same length, so a page — and a total — read against the older one is
        dropped, as is one that outlived its filter or a server render.
      */
      setLoaded(prev => (
        prev.photos === base
          ? { ...prev, photos: [...base, ...next.photos], total: next.total }
          : prev
      ))
    }
    catch {
      // Swallowed deliberately, like the nav's. A failed *extra* page leaves the photographs
      // already on screen intact and the button available to try again; throwing would replace a
      // working page with an error screen over content the visitor is not waiting for.
    }
    finally {
      setLoading(false)
    }
  }, [loading, hasMore, photos, loaded.tags])

  /**
   * The sentinel, watched by a callback ref rather than attached once on mount.
   *
   * It sits inside the branch that is hidden while the showcase is open, so opening a photograph
   * destroys this element and closing it creates a different one. An observer attached at mount
   * would afterwards be holding a detached node, and infinite scroll would silently stop working
   * for the rest of the session — silently being the problem, since the Load more button keeps
   * working and nothing looks broken. React 19 lets a ref callback return its own cleanup, which is
   * the exact analogue of Vue's `watch(templateRef, (el, _prev, onCleanup) => …)`.
   *
   * **Two things here are load-bearing.** `useCallback([])` gives the ref a stable identity: a
   * fresh function each render makes React detach and re-attach the ref every render, re-creating
   * the observer each time. And because the identity is stable it cannot close over a fresh
   * `loadMore`, hence the ref indirection — without it the observer would call the first render's
   * `loadMore` forever, with `photos.length` frozen at zero.
   *
   * `rootMargin` starts the fetch while the sentinel is still 800px below the fold, so the next
   * batch is usually in place before the visitor reaches the end of the current one.
   */
  const loadMoreRef = useRef(loadMore)
  useEffect(() => {
    loadMoreRef.current = loadMore
  })

  const sentinelRef = useCallback((node: HTMLElement | null) => {
    if (!node) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMoreRef.current()
      },
      { rootMargin: '800px' },
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  /**
   * Scrolling back to the top on a filter change is the point of the filter — landing halfway down
   * a different set of photographs reads as the page having broken.
   *
   * Keyed on what the grid shows, so it happens as the new photographs arrive. Skipped on first
   * render, which is what the ref is for — a deep link that also carries `?photo=` must not be
   * yanked to the top before `useShowcase` has saved its position.
   */
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    window.scrollTo({ top: 0 })
  }, [loaded.key])

  /**
   * The showcase — one photograph, alone, at `?photo=<_id>`.
   *
   * ## Why this page needs a lookup and `/gallery/<slug>` does not
   *
   * A gallery is unpaged, so its photographs are all in memory and the id always resolves out of
   * the array. This page holds 24 at a time out of a set that will be ~250, so a link someone
   * shared can name a photograph nobody on this device has scrolled to.
   *
   * The server resolves that case for a hard load — `deepLinked` — so a shared link paints the
   * photograph in the server HTML and costs no client request. This effect covers the other one: a
   * `pushState` open of an id that is not in the loaded list, which cannot happen from a tile
   * (those are all loaded) but can happen from Back and Forward across a filter change.
   *
   * The `fetched` map replaces the Nuxt version's single id-plus-comparison. A map cannot show the
   * previous photograph under the new address, which is the bug that comparison existed to prevent.
   */
  // The view is the grid on screen (`loaded.key`), not the chips: a scroll position is measured
  // against the photographs displayed, and must stop applying when a pending filter replaces them.
  const showcase = useShowcase(photos, loaded.key)

  const [fetched, setFetched] = useState<Record<string, PhotoProjection | null>>(() =>
    deepLinked ? { [deepLinked._id]: deepLinked } : {},
  )
  const [pendingId, setPendingId] = useState<string | null>(null)

  const { photoId, inList } = showcase

  useEffect(() => {
    if (!photoId || inList || photoId in fetched) return

    let cancelled = false
    setPendingId(photoId)

    /*
      **Only a request that actually answered gets written to `fetched`.** The failure path
      clears `pendingId` and records nothing, so the lookup runs again if the visitor comes back
      to this id.

      The shape this replaces had `.catch(() => null)` *before* the write, which turned a dropped
      connection, a 500 or a malformed body into an entry meaning "no such photograph". The
      `photoId in fetched` guard above then blocked every retry for the rest of the session, and
      the showcase announced "That photo is not here — it may have been removed." about a
      photograph that exists. That is this project's oldest bug wearing new clothes: a request
      that did not happen must never look like a query that found nothing. `orThrow` makes the
      server side of that structural; this is the client side, and it has to be written by hand.

      One honest limit: `/api/photos/[id]` answers `null` on its *own* transport failure, so a
      Sanity outage still reaches here as a well-formed "not found". Fixing that means the route
      distinguishing the two in its status code, which is a change to a public endpoint's
      contract and out of scope for this.
    */
    fetch(`/api/photos/${encodeURIComponent(photoId)}`)
      .then((response) => {
        if (!response.ok) throw new Error(`/api/photos/${photoId} responded ${response.status}`)
        return response.json() as Promise<PhotoProjection | null>
      })
      .then((photo) => {
        if (cancelled) return
        setFetched(prev => ({ ...prev, [photoId]: photo }))
        setPendingId(current => (current === photoId ? null : current))
      })
      .catch(() => {
        if (cancelled) return
        setPendingId(current => (current === photoId ? null : current))
      })

    return () => {
      cancelled = true
    }
  }, [photoId, inList, fetched])

  const showcased = inList ?? (photoId ? fetched[photoId] ?? null : null)

  /**
   * True while a lookup for the id in the URL is still out.
   *
   * Without it the "not here" branch fires the moment a deep link opens — nothing is resolved yet —
   * so a perfectly good photograph announces itself as missing and then appears.
   */
  const showcasePending = Boolean(photoId) && !inList && pendingId === photoId

  return (
    <div className="space-y-8.5">
      {/*
        The heading and the filter row stay above the showcase, so the outline and the way back to a
        filtered view are the same whether one photograph is open or all of them are.
        `tabIndex={-1}` on the heading is where focus lands when the showcase closes and the tile
        that opened it cannot be found — a deep link, most often.
      */}
      <header className="space-y-5">
        <h2 tabIndex={-1} className="type-display-md text-ink outline-none">
          All Shots
        </h2>

        <FilterBar tags={tagsInUse} active={selected} onToggle={toggle} onClear={clear} />
      </header>

      {showcase.isOpen
        ? (
            /*
              Rendered instead of the grid, not over it, so "all other photos hidden" means not
              rendered. Hiding with a class would keep up to 200 `<li>` in the DOM, which is the
              weight the paging exists to bound; the scroll position it collapses is saved and
              restored by `useShowcase`.
            */
            <PhotoShowcase
              photo={showcased}
              pending={showcasePending}
              closeHref={showcase.closeHref}
              previousHref={showcase.previous ? showcase.openHref(showcase.previous._id) : null}
              nextHref={showcase.next ? showcase.openHref(showcase.next._id) : null}
              onNavigate={showcase.pushTo}
              onClose={showcase.close}
              siteTitle={siteTitle}
            />
          )
        : (
            <>
              {photos.length
                ? (
                    <GalleryGrid
                      photos={photos}
                      compact
                      renderPhoto={({ photo, sizes }) => (
                        <PhotoLink
                          photo={photo}
                          sizes={sizes}
                          href={showcase.openHref(photo._id)}
                          onOpen={showcase.open}
                        />
                      )}
                    />
                  )
                : (
                    <div className="max-w-read space-y-3.5">
                      <p className="type-body-lg text-muted">No photos here.</p>

                      {/*
                        Only when a filter is what emptied the page. With nothing selected there is
                        nothing to clear, and a "show all shots" link on the unfiltered index would
                        point at the page you are already on.
                      */}
                      {loaded.tags.length > 0 && (
                        <button
                          type="button"
                          className="type-body-sm-strong inline-block uppercase tracking-[0.1em] text-ink underline"
                          onClick={clear}
                        >
                          Show all shots
                        </button>
                      )}
                    </div>
                  )}

              {/*
                The running count, announced. `role="status"` is an implicit `aria-live="polite"`,
                and the element is in the DOM from the first render — a live region added to the
                page at the moment it first has something to say is not announced by most screen
                readers.
              */}
              <p role="status" className="type-caption text-muted">
                {filtering
                  ? 'Loading photos…'
                  : photos.length > 0
                    && `Showing ${photos.length} of ${loaded.total} ${loaded.total === 1 ? 'photo' : 'photos'}`}
              </p>

              {/*
                Not behind `hasMore`; `loadMore` already refuses to do anything when there is
                nothing left, so that condition would buy nothing and cost the element the observer
                is watching.
              */}
              <div ref={sentinelRef} aria-hidden="true" />

              {/*
                The keyboard and assistive-tech path to the next batch, and the only one that exists
                before a scroll happens. It is a real control rather than a fallback that appears
                when something fails, because tabbing through a grid never fires a scroll observer.
              */}
              {hasMore && (
                <div>
                  <button
                    type="button"
                    className="type-body-sm-strong border border-ink px-5 py-3 uppercase tracking-[0.1em] text-ink transition-colors hover:bg-ink hover:text-canvas disabled:opacity-50"
                    disabled={loading}
                    onClick={() => void loadMore()}
                  >
                    {loading ? 'Loading…' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
    </div>
  )
}
