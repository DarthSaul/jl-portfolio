import 'server-only'

import { cache } from 'react'

import type { PhotoProjection } from './queries/photo'
import { INDEX_QUERY, PAGE_SIZE } from './queries/allShots'
import type { SanityResult } from './fetch'
import { sanityFetch } from './fetch'

/**
 * The /gallery/all index, read whole once and answered from memory.
 *
 * `INDEX_QUERY` takes no parameters, so every address on the index — every tag combination, every
 * `?photo=` deep link, every "load more" offset — shares one Data Cache entry. See the note on
 * `INDEX_QUERY` for the crawler that made this necessary. The three readers are the page, the
 * paging route and the by-id route; each takes what it needs from the same result.
 *
 * `cache()` dedupes the read within one render (`generateMetadata` and the page both call it). The
 * route handlers get no benefit from it and need none: across requests the Data Cache is what
 * keeps Sanity out of the loop.
 */
export const readIndex = cache((): Promise<SanityResult<typeof INDEX_QUERY>> => sanityFetch(INDEX_QUERY))

type Index = NonNullable<Awaited<ReturnType<typeof readIndex>>['data']>
type IndexPhoto = Index['photos'][number]

/**
 * Drop `tagSlugs` before a photograph leaves the server.
 *
 * It exists for filtering and nothing on the client reads it, so sending it would be a few bytes
 * per photograph on every page and a field no component's type admits to.
 */
function toProjection({ tagSlugs: _tagSlugs, ...photo }: IndexPhoto): PhotoProjection {
  return photo
}

/**
 * The visible set under a tag selection. Empty selection means everything.
 *
 * Union, exactly as the GROQ `references()` filter it replaced: a photograph carrying any selected
 * tag is in. `filterTags` is already deduplicated, sorted and capped by `readTags`.
 */
function filtered(index: Index, filterTags: string[]): IndexPhoto[] {
  if (!filterTags.length) return index.photos
  const selected = new Set(filterTags)
  return index.photos.filter(photo => (photo.tagSlugs ?? []).some(slug => slug != null && selected.has(slug)))
}

/** The first page, the total and the filter row — what the page renders on the server. */
export function firstPage(index: Index, filterTags: string[]) {
  const photos = filtered(index, filterTags)
  return {
    photos: photos.slice(0, PAGE_SIZE).map(toProjection),
    total: photos.length,
    tagsInUse: index.tagsInUse,
  }
}

/**
 * One slice, and the size of the whole selection — "load more", and the first page of a filter
 * chosen in the browser. The caller clamps `end - offset` to `PAGE_SIZE`.
 */
export function slice(index: Index, filterTags: string[], offset: number, end: number) {
  const photos = filtered(index, filterTags)
  return { photos: photos.slice(offset, end).map(toProjection), total: photos.length }
}

/**
 * One photograph by id, for the showcase, or `null`.
 *
 * Found in the visible set, so a hidden photograph is unreachable through the index by
 * construction — the property `PHOTO_BY_ID_QUERY` used to guarantee by restating
 * `INDEX_VISIBILITY`. The tag filter is deliberately not applied: `?tag=life&photo=X` resolves X
 * whether or not X carries the tag, because a filter is a view of the set, not the set.
 */
export function photoById(index: Index, photoId: string): PhotoProjection | null {
  const photo = index.photos.find(candidate => candidate._id === photoId)
  return photo ? toProjection(photo) : null
}
