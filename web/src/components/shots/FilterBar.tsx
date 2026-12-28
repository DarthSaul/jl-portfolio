import type { TagOption } from '@/sanity/queries/allShots'

/**
 * The tag filter row on /gallery/all.
 *
 * DESIGN.md has no filter component, so this is built from the two it does define, used at their
 * stated polarity: `button-outline` (canvas fill, 1px ink border, ink text) for the inactive state
 * and `button-primary` (ink fill, canvas text) for the active one. Square corners, because the spec
 * calls `{rounded.none}` non-negotiable and a pill would be the one shape on the site that is
 * neither square nor a social icon.
 *
 * The type is `body-sm-strong` rather than the spec's `button-md`. `button-md` is 16px/700 and
 * sized for a CTA someone clicks once; a row of six of them is a wall. 14px/700 uppercase is what
 * every other small structural label on this site already uses — the nav, READ MORE, the eyebrow —
 * so the row reads as navigation, which is what it is.
 *
 * ## Many at once, and no ALL
 *
 * Each chip toggles its own tag in or out of the selection, and the selection is a **union**: a
 * photograph carrying any selected tag is shown. Adding a filter therefore always widens the set,
 * which is what makes ticking a second one safe — with roughly one trip tag per photograph, an
 * intersection would empty the page on the second click.
 *
 * The ALL chip is gone. It existed to express "no filter" as something to click, and under multiple
 * selection that state has a better name: nothing is selected. What replaces it is CLEAR, which
 * appears only when there is something to clear.
 *
 * ## Buttons, not links (2026-12)
 *
 * Each chip was a `<Link>` to the current selection with its tag toggled, so the row published
 * 2^n addresses for n tags and crawlers walked them (see `INDEX_QUERY`). A `<button>` has no
 * address, so there is nothing to follow. The selection now lives in `AllShotsView`'s state, and a
 * change fetches its first page from `/api/photos` instead of navigating.
 *
 * What that gives up: a mix of tags is no longer in the address, so it cannot be shared and a
 * refresh loses it. One tag still is — `AllShotsView` mirrors a selection of exactly one into
 * `?tag=`, and the server still renders that address. Before hydration the chips do nothing.
 *
 * `aria-pressed` marks the active chips: they are toggles now, not locations. The active styling
 * reads the same attribute, so the two cannot disagree.
 */
const BASE
  = 'type-body-sm-strong inline-block border border-ink px-4 py-2 uppercase tracking-[0.1em] '
    + 'transition-colors text-ink hover:bg-ink hover:text-canvas '
    + 'aria-pressed:bg-ink aria-pressed:text-canvas'

export function FilterBar({
  tags,
  active,
  onToggle,
  onClear,
}: {
  /**
   * Only tags actually carried by visible photographs — see `tagsInUse` in the query, which also
   * does the ordering now.
   *
   * `TagOption[]` is read off the generated query result. It used to be `PhotoTag[]`, a union of
   * string literals from the schema's hardcoded vocabulary, paired with a `TAG_LABELS` map in the
   * app that the compiler kept exhaustive. Both are gone: a tag is a document, so its name arrives
   * with the query and there is no second copy to keep honest.
   */
  tags: TagOption[]
  /**
   * The slugs currently selected. Empty means unfiltered.
   *
   * Plain `string[]`, deliberately not narrowed: it can start from the query string, where a
   * visitor can type anything, and narrowing it would mean asserting a union over input nothing
   * validates. It is only ever compared.
   */
  active: string[]
  /** Add the tag to the selection, or take it out. */
  onToggle: (slug: string) => void
  onClear: () => void
}) {
  return (
    <div role="group" aria-label="Filter photos">
      <ul className="flex flex-wrap gap-2">
        {tags.map(tag => (
          <li key={tag.slug}>
            <button
              type="button"
              aria-pressed={active.includes(tag.slug)}
              className={BASE}
              onClick={() => onToggle(tag.slug)}
            >
              {tag.title}
            </button>
          </li>
        ))}

        {/*
          Only when there is something to clear. Underlined text rather than a bordered chip, so it
          reads as an action on the row instead of a seventh tag in it — the same treatment the
          empty state's way back already uses.
        */}
        {active.length > 0 && (
          <li>
            <button
              type="button"
              className="type-body-sm-strong inline-block px-2 py-2 uppercase tracking-[0.1em] text-muted underline transition-colors hover:text-ink"
              onClick={onClear}
            >
              Clear
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}
