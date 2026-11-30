/**
 * The photo projection, shared by every query that resolves a photo reference.
 *
 * Not a route, which makes this the one file in `queries/` that breaks the one-file-per-route
 * convention — deliberately. Rule 1 means every route reaches photographs the same way, through
 * `->`, and the alternative is pasting these seven lines into six query files and having
 * `SanityPhoto` accept six structurally-identical-but-separately-maintained shapes.
 *
 * Interpolating a constant into `defineQuery` is resolved by Sanity's typegen parser, so the
 * generated result types stay accurate. Verify that after any edit here: the check is that
 * `HOME_QUERYResult` still names `lqip`, `width` and `height` rather than collapsing to
 * `unknown`.
 *
 * `image.asset->` is the second half of Rule 1. The photo document holds the only image field
 * in the schema; everything upstream of it holds a reference, and this is where those get
 * resolved into something with a URL.
 */
export const PHOTO_PROJECTION = `
  _id,
  alt,
  caption,
  "asset": image.asset->{
    url,
    "lqip": metadata.lqip,
    "width": metadata.dimensions.width,
    "height": metadata.dimensions.height
  }
`

/**
 * The index's visible set — which photographs /gallery/all lists — defined once.
 *
 * Two ways she can hide a photograph from the index, and only two: flag the photograph itself
 * (`photo.excludeFromIndex`), or flag every tag it carries (`tag.excludeFromIndex`). One
 * visible tag keeps a photograph on the page, and an untagged photograph is always on it —
 * the tag rule reaches nothing it does not touch. Both flags read `!= true`, so a document
 * that has never stored the field is visible, which is what made shipping the schema change
 * a no-op until she ticks a box.
 *
 * The `coalesce` is load-bearing: `count()` of a missing field is null, null comparisons are
 * falsy, and most photographs carry no `tags` field at all — without it the untagged majority
 * of the index silently vanishes. Verified against the live dataset: with the coalesce the
 * unfiltered count matches the total; without it, only the tagged photographs survive.
 *
 * Interpolated into `INDEX_QUERY` in `allShots.ts`. The index's page, total, "load more" slice
 * and the showcase's by-id lookup are all read from that one result in memory, so the predicate
 * now has exactly one reader — see the note there for why.
 */
export const INDEX_VISIBILITY = `excludeFromIndex != true && (count(coalesce(tags, [])) == 0 || count(tags[@->excludeFromIndex != true]) > 0)`

/**
 * What the projection above resolves to, for `SanityPhoto` to take as a prop.
 *
 * Read off a generated query result rather than written out, because CLAUDE.md forbids a
 * hand-maintained shape sitting parallel to the generated ones — that is how a query and a
 * component drift. Any query using `PHOTO_PROJECTION` produces this same shape, so the home
 * page is only the arbitrary one that happens to name it.
 *
 * This import also reaches `sanity.types.ts`, whose trailing `declare module '@sanity/client'`
 * block is what types every query result. That augmentation only applies while the file is in
 * the TypeScript program — tsconfig's glob covers it from the `web/` root, so no special case
 * is needed any more, but know what its absence looks like: `ClientReturn` falls back to its
 * second type argument, `sanityFetch` pins that to `unknown`, and every page stops compiling.
 * It used to fall back to `any` and stop *checking* instead. See `sanity/fetch.ts`.
 */
export type PhotoProjection = NonNullable<
  import('~~/sanity.types').HOME_QUERY_RESULT
>['featuredPhotos'][number]['photo']
