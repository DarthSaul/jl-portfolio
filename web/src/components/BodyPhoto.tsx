import type { POST_QUERY_RESULT } from '~~/sanity.types'

import { SanityPhoto } from './SanityPhoto'

/** The `postPhoto` member of a body, read off the generated result rather than restated. */
export type PostPhoto = Extract<
  NonNullable<POST_QUERY_RESULT>['body'][number],
  { _type: 'postPhoto' }
>

/**
 * A photograph between two paragraphs — the `postPhoto` member of a body, whether that body is a
 * writing post or the Bio page. Rendered by `ProseBody`, which is the only caller.
 *
 * RULE 1 at the render layer. Everything shown here belongs to the photo document: the caption
 * below, and the alt text `SanityPhoto` reads for itself. Nothing is passed in by the essay that
 * contains it, so fixing a caption in the Studio fixes it in every post the photograph appears in.
 *
 * RULE 2. `layout` is a preset, not a positioning control — a fixed list, no numbers, each
 * branch responsive on its own terms. `objects/postPhoto.ts` argues that distinction at length;
 * the short version is that she chooses *which arrangement*, never a measurement, and both
 * arrangements work at every width without her checking.
 *
 * A third value would be a value in that list and a branch here, always together. Note the
 * `satisfies` on the class map below: it is exhaustive over the schema's own union, so adding a
 * value in the Studio and forgetting the branch is a typecheck failure rather than a photo that
 * silently renders as something else. Same guarantee `PRESETS` gives in `shots/GalleryView.tsx`.
 *
 * ## Two things this component still does not decide
 *
 * **Which side a wrapped photograph takes.** That alternates down the page and therefore depends
 * on how many wrapped photographs came before it, which this component cannot see. `ProseBody`
 * counts and passes `side`. It is a consequence of document order, not a field.
 *
 * **What a missing `layout` means.** Every photograph placed before the field existed has no
 * value, and `?? 'wrap'` is what keeps those rendering exactly as they always did rather than
 * silently rearranging her published posts. The schema leaves the field optional for the same
 * reason.
 */

/**
 * `md:` throughout, because none of this applies on a phone. A 350px float in a 390px viewport
 * leaves an unreadable ribbon of text beside it, so below `md` every photograph is full width
 * whatever she picked — which is the one place the preset is overridden, and it is overridden
 * towards the arrangement that always works.
 *
 * `md:clear-both` is on **both** variants, and the full-width one needs it quite as much. A float
 * is out of flow, so a following block box does not move down for it — only its line boxes
 * shorten, and a figure holding an image has none. Without the clear, a full-width photograph that
 * follows a wrapped one closely enough is drawn straight through it.
 */
const LAYOUTS = {
  wrap: 'w-full md:mb-3.5 md:w-[350px] md:clear-both',
  // Centred sizes are bounds at every width (a phone shows the small one at 350px or the column,
  // whichever is narrower), so they need no `md:` — nothing sits beside them to be squeezed.
  centredSmall: 'mx-auto w-full max-w-[350px] md:clear-both',
  centredMedium: 'mx-auto w-full max-w-read md:clear-both',
  full: 'w-full md:clear-both',
} satisfies Record<NonNullable<PostPhoto['layout']>, string>

/**
 * A full-width photo's `sizes`. Both bodies (a post, /bio) fill the main column: the viewport less
 * its two gutters at each of `main-column`'s steps in `globals.css` (1.25rem, 2.5rem from `lg`,
 * 3.5rem from `xl`), capped at 1328px (`--container-shell` 90rem less two `xl` gutters — the same
 * figure `PhotoShowcase` uses). Change the gutters and this follows them.
 */
const FULL_SIZES
  = '(min-width: 90rem) 1328px, (min-width: 80rem) calc(100vw - 7rem), (min-width: 64rem) calc(100vw - 5rem), calc(100vw - 2.5rem)'

const SIZES = {
  wrap: '(min-width: 768px) 350px, 100vw',
  centredSmall: 'min(350px, 100vw)',
  centredMedium: 'min(46.875rem, 100vw)', // --container-read
  full: FULL_SIZES,
} satisfies Record<NonNullable<PostPhoto['layout']>, string>

const FLOAT = {
  right: 'md:float-right md:ml-8',
  left: 'md:float-left md:mr-8',
} as const

export function BodyPhoto({
  value,
  side,
}: {
  value: PostPhoto
  /** Which way a wrapped photo floats. Ignored when the layout is full width. */
  side?: 'left' | 'right'
}) {
  const layout = value.layout ?? 'wrap'

  // `sizes` follows the layout, not the viewport: a wrapped or small photo never exceeds 350px,
  // while a full-width one fills the main column. Asking for the larger ladder in every case would
  // download several times the pixels a small photo can show.
  const sizes = SIZES[layout]

  const float = layout === 'wrap' && side ? FLOAT[side] : ''

  return (
    <figure className={`${LAYOUTS[layout]} ${float}`.trim()}>
      <SanityPhoto photo={value.photo} sizes={sizes} />

      {value.photo.caption && (
        <figcaption className="type-caption mt-2.5 text-muted">{value.photo.caption}</figcaption>
      )}
    </figure>
  )
}
