import { defineQuery } from 'groq'

import { INDEX_VISIBILITY, PHOTO_PROJECTION } from './photo'

/**
 * How many photographs arrive per request. Large enough to fill a wide screen, small enough to be
 * cheap.
 *
 * It lives beside the query it sizes because it has **two** readers that must agree: the page
 * sends the first slice with it, and `app/api/photos` clamps its own slice to it so a public
 * endpoint cannot be asked for the whole set at once. Two copies of this number would mean a cap
 * that silently stopped matching the page size.
 *
 * 24 is untested against real volume — the dataset holds ~28 photographs and she is expected to
 * upload ~250. The figure to re-measure is not the document count but the first page's LQIP weight,
 * roughly a kilobyte per photo. See CLAUDE.md.
 */
export const PAGE_SIZE = 24

/**
 * /gallery/all — the index of everything she has uploaded, **fetched whole and with no parameters**.
 *
 * ## Why one query with no parameters (2026-11)
 *
 * This used to be three queries — the first page, a "load more" slice and a by-id lookup — each
 * parameterised by the tag filter, the slice and the photo id. Every distinct parameter set is a
 * distinct Data Cache entry, and so a distinct request to Sanity. That is fine for a visitor, who
 * reaches a handful of filters. It is not fine for a crawler: the tag chips are links that toggle
 * a tag in or out, so with 19 tags the index exposes 2^19 filtered addresses, each of those
 * multiplied by every `?photo=` deep link, and every one of them is a cache miss. In late
 * November 2026 Amazonbot walked that space at ~900 requests an hour and the project ran ~30,000
 * API CDN requests a day against the Free plan's million a month.
 *
 * So the server now reads the whole visible index once — one cache key, whatever the address —
 * and filters, slices, counts and looks up by id in memory (`sanity/photoIndex.ts`). However many
 * addresses a crawler invents, Sanity sees at most one request for this query per revalidation
 * window. The browser still receives one page at a time: the slicing moved from GROQ to the server,
 * not to the client, so the LQIP weight the paging exists to bound is unchanged on the wire.
 *
 * What it costs: the Data Cache entry holds every visible photograph's projection, roughly a
 * kilobyte each for the LQIP. ~250 photographs is ~300 kB, well inside the cache's 2 MB per-entry
 * limit. If the archive ever grows towards a few thousand, revisit — the limit fails by *not
 * caching*, which would bring the original problem back quietly.
 *
 * ## The visible set, defined once — now literally once
 *
 * The filter is `INDEX_VISIBILITY` from `queries/photo.ts`: hidden only if she said so, per
 * photograph or by every one of its tags. Each flag reads `!= true` rather than `!x` or
 * `== false` because the fields are optional — a missing field must mean visible.
 *
 * Because the by-id lookup now finds the photograph in this same list, it applies
 * `INDEX_VISIBILITY` by construction: a hidden photograph is not in the list, so `?photo=` cannot
 * reach it through the index. That used to be a restatement of the predicate in a second query;
 * now there is nothing to restate.
 *
 * ## Filtering, in memory
 *
 * `tagSlugs` carries every tag the photograph references, hidden tags included, which is exactly
 * what the GROQ filter `references(*[_type == "tag" && slug.current in $filterTags]._id)` used to
 * match. **Union, not intersection**: a photograph carrying any selected tag is in, so adding a
 * filter always widens the set. A dangling reference dereferences to `null` and matches nothing,
 * as it did in GROQ.
 *
 * `tagsInUse` powers the filter row and is deliberately computed from photographs rather than
 * being every tag she has made: a filter that returns nothing is worse than a filter that is
 * absent. It ignores the selection — the row must keep offering the other tags once one is
 * chosen — but it respects both hide flags: the tag's own `excludeFromIndex != true` drops a
 * hidden tag's chip, and the photo subquery's flag drops a tag carried only by photographs she
 * has hidden one by one. The photo subquery deliberately does NOT restate the every-tag-hidden
 * rule, because it cannot change the answer: any tag that survives the outer filter is
 * visible, and a photograph carrying a visible tag is on the index by definition.
 *
 * The order is the order the page shows: newest `dateTaken` first, `_createdAt` breaking ties.
 */
export const INDEX_QUERY = defineQuery(`
  {
    "photos": *[_type == "photo" && ${INDEX_VISIBILITY}]
      | order(dateTaken desc, _createdAt desc){ ${PHOTO_PROJECTION}, "tagSlugs": tags[]->slug.current },

    "tagsInUse": *[_type == "tag" && excludeFromIndex != true && _id in array::unique(
      *[_type == "photo" && excludeFromIndex != true && count(tags) > 0].tags[]._ref
    )] | order(title asc){ title, "slug": slug.current }
  }
`)

/**
 * One chip in the filter row, exactly as `tagsInUse` projects it.
 *
 * Read back off the generated result rather than written out, for the reason `PhotoProjection`
 * is: a hand-written shape sitting parallel to a generated one is how a query and a component
 * drift.
 */
export type TagOption = NonNullable<
  import('~~/sanity.types').INDEX_QUERY_RESULT
>['tagsInUse'][number]
