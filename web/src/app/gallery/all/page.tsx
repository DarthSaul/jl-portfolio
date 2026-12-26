import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { cache } from 'react'

import { AllShotsView } from '@/components/shots/AllShotsView'
import { readPhotoId, readTags } from '@/lib/showcase'
import { orThrow } from '@/sanity/fetch'
import { firstPage, photoById, readIndex } from '@/sanity/photoIndex'
import { getSiteSettings } from '@/sanity/siteSettings'

/**
 * /gallery/all — every photograph she has uploaded, minus the ones she has hidden.
 *
 * **A static route, so it wins over `[slug]`.** That shadowing is why `gallery.ts` refuses a slug
 * of "all": without the guard a gallery could claim this address, publish cleanly and then be
 * permanently unreachable with nothing saying why.
 *
 * The server half. It owns `searchParams`, the first page, the tag list and the deep-link lookup;
 * `AllShotsView` owns paging, the observer and the showcase. Splitting there is what keeps the
 * first paint a real server render — the filtered, paged page arrives as HTML — while the parts
 * that genuinely need a browser stay in the browser.
 *
 * Dynamic, because it reads `searchParams`. The Sanity read is still cached, and it is **one**
 * read whatever the address: `readIndex` fetches the whole visible index with no parameters, and
 * the filter, the first page and the deep link are all taken from it in memory. See
 * `sanity/photoIndex.ts` for why — a crawler walking the tag combinations used to make every
 * address a separate Sanity request.
 */

/** The whole index, unwrapped. `readIndex` is already `cache()`d, so this costs one read per render. */
const index = cache(async () => orThrow(await readIndex()))

export async function generateMetadata({
  searchParams,
}: PageProps<'/gallery/all'>): Promise<Metadata> {
  const query = await searchParams
  const tags = readTags(query.tag)
  const photoId = readPhotoId(query.photo)

  const photo = photoId ? photoById(await index(), photoId) : null

  return {
    // A showcased photograph titles the page, so a shared link says what it is. `caption || alt` is
    // the fallback chain `photo.ts`'s Studio preview already uses.
    title: photo ? photo.caption || photo.alt : 'All Shots',

    // Noindex on the filtered views, and on the showcase. Every filtered permutation is the same
    // photographs in a different order, and letting a crawler index near-duplicates of one page is
    // how a small site competes with itself in search results. A showcased photograph is the same
    // argument again: it is reachable from here and from every gallery it appears in.
    ...(tags.length || photoId ? { robots: { index: false, follow: true } } : {}),
  }
}

export default async function AllShotsPage({ searchParams }: PageProps<'/gallery/all'>) {
  const query = await searchParams
  const tags = readTags(query.tag)
  const photoId = readPhotoId(query.photo)

  /**
   * An address naming two or more tags goes to the plain index (2026-12).
   *
   * Nothing on the site links to one any more — the chips are buttons and a mix of tags lives only
   * in the browser — but crawlers hold thousands from when they were links. Counted after
   * `readTags`, so `?tag=a&tag=a` is still one tag and still renders. `?photo=` is carried over: a
   * shared photograph should survive losing its filter. Temporary (307), like every other redirect
   * here.
   */
  if (tags.length > 1) {
    redirect(photoId ? `/gallery/all?photo=${encodeURIComponent(photoId)}` : '/gallery/all')
  }

  const all = await index()
  const first = firstPage(all, tags)

  /**
   * The deep-link fallback, and the guard is the point of it.
   *
   * A hard load of `?photo=<id>` resolves the photograph on the server so a shared link paints it
   * in the HTML. It is a lookup in the index already in memory, so it costs no request; the guard
   * only keeps a photograph that is already in the first page from being sent twice.
   */
  const inFirstPage = photoId ? first.photos.find(photo => photo._id === photoId) ?? null : null
  const deepLinked = photoId && !inFirstPage ? photoById(all, photoId) : null
  const { title: siteTitle } = await getSiteSettings()

  return (
    <AllShotsView
      initialPhotos={first.photos}
      total={first.total}
      tagsInUse={first.tagsInUse}
      activeTags={tags}
      filterKey={tags.join(',')}
      deepLinked={deepLinked}
      siteTitle={siteTitle}
    />
  )
}
