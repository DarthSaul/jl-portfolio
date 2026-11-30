import { photoById, readIndex } from '@/sanity/photoIndex'

/**
 * One photograph by id, for a showcase opened on `/gallery/all` past the first page.
 *
 * A gallery never needs this — `GALLERY_QUERY` returns its whole array, so the id resolves with a
 * `find`. The index pages, so a link someone shared can name a photograph nobody on this device has
 * scrolled to, and a client-side open of one already appended still needs nothing.
 *
 * Looked up in the same parameterless index read as the page (`sanity/photoIndex.ts`), so every id
 * shares one Data Cache entry rather than costing a Sanity request each, and a photograph hidden
 * from the index is not in that list to be found: the hide flags hold here by construction.
 *
 * `null` on both "not found" and "the request failed", for the same reason the paging handler
 * answers `[]`: the showcase renders a message and a way back, never an error screen. See
 * `PhotoShowcase`.
 *
 * `force-dynamic` and the server-only client, for the reasons in `../route.ts`.
 */
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: RouteContext<'/api/photos/[id]'>) {
  const { id } = await params
  const { data } = await readIndex()

  return Response.json(data ? photoById(data, id) : null)
}
