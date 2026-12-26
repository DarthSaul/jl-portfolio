// With web dependencies installed, use Node 24 and jsdom:
// npm install --no-save jsdom@29.1.1
// node --test tests/gallery-filter.test.mjs
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { JSDOM } from 'jsdom'
import { act, createElement as h, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const src = new URL('../src/', import.meta.url)
const compilerOptions = { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }

// Load the same @/ aliases and extensionless TypeScript imports as the app. Substitute only
// the framework/external boundaries needed by these tests; all gallery state and data logic is real.
const stubs = new Map([
  [new URL('./next-link.stub.mjs', import.meta.url).href, `import { createElement as h } from 'react'
    export default ({ prefetch, ...props }) => h('a', {
      ...props, 'data-prefetch': prefetch === undefined ? 'default' : String(prefetch),
    })`],
  [new URL('sanity/client.ts', src).href, `export const client = {
    fetch() { throw new Error('Install a Sanity fixture before reading') },
  }`],
  [new URL('sanity/siteSettings.ts', src).href,
    `export const getSiteSettings = async () => ({ title: 'Test portfolio' })`],
  [new URL('components/SanityPhoto.tsx', src).href, 'export const SanityPhoto = () => null'],
  [new URL('components/shots/PhotoShowcase.tsx', src).href,
    `import { createElement as h } from 'react'
    export const PhotoShowcase = ({ photo, onClose }) =>
      h('button', { onClick: onClose }, 'Close ' + photo.alt)`],
])
const linkStub = new URL('./next-link.stub.mjs', import.meta.url).href
const loader = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/link') return { url: linkStub, shortCircuit: true }
    if (specifier === 'next/navigation') return next('next/navigation.js', context)
    if (specifier === 'server-only') return next('next/dist/compiled/server-only/empty.js', context)

    const parent = context.parentURL
    const url = specifier.startsWith('@/')
      ? new URL(specifier.slice(2), src)
      : parent?.startsWith(src.href) && specifier.startsWith('.')
        ? new URL(specifier, parent)
        : null
    if (url) {
      for (const suffix of ['', '.ts', '.tsx']) {
        const candidate = url.href + suffix
        if (existsSync(fileURLToPath(candidate))) return { url: candidate, shortCircuit: true }
      }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (stubs.has(url)) return { format: 'module', source: stubs.get(url), shortCircuit: true }
    if (url.startsWith(src.href) && /\.tsx?$/.test(url)) {
      const fileName = fileURLToPath(url)
      const source = ts.transpileModule(readFileSync(fileName, 'utf8'), { fileName, compilerOptions })
      return { format: 'module', source: source.outputText, shortCircuit: true }
    }
    return next(url, context)
  },
})
after(() => loader.deregister())

const { GET } = await import('@/app/api/photos/route')
const { default: AllShotsPage } = await import('@/app/gallery/all/page')
const { default: robots } = await import('@/app/robots')
const { default: NotFound } = await import('@/app/not-found')
const { AllShotsView } = await import('@/components/shots/AllShotsView')
const { FeaturedPhotos } = await import('@/components/home/FeaturedPhotos')
const { HeroCarousel } = await import('@/components/home/HeroCarousel')
const { SiteNavList } = await import('@/components/SiteNavList')
const { SITE, SITE_FALLBACK } = await import('@/content/site')
const { client } = await import('@/sanity/client')
const { PAGE_SIZE } = await import('@/sanity/queries/allShots')
const { PathnameContext, SearchParamsContext } = await import('next/dist/shared/lib/hooks-client-context.shared-runtime.js')
const { getURLFromRedirectError, getRedirectStatusCodeFromError } =
  await import('next/dist/client/components/redirect.js')

const tagsInUse = [
  { title: 'Life', slug: 'life' },
  { title: 'Japan', slug: 'Japan ' },
]
const photo = (_id) => ({ _id, alt: _id, asset: { width: 1600, height: 1000 } })
const api = (query = '') => GET(new Request('https://example.test/api/photos' + query))
const page = (query) => AllShotsPage({ searchParams: Promise.resolve(query) })

test('photos API returns the union count independently of the clamped page size and offset', async (t) => {
  const matches = Array.from({ length: PAGE_SIZE + 2 }, (_, index) => photo('match-' + index))
  t.mock.method(client, 'fetch', async () => ({
    tagsInUse,
    photos: [
      { ...photo('unrelated'), tagSlugs: [null, 'Japan'] },
      ...matches.map((item, index) => ({
        ...item,
        tagSlugs: index === 0 ? ['life', 'Japan '] : [index % 2 ? 'life' : 'Japan '],
      })),
    ],
  }))

  const response = await api('?tag=life&tag=Japan+&tag=life&offset=1&end=9999')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('X-Total-Count'), String(matches.length))
  assert.deepEqual(await response.json(), matches.slice(1, PAGE_SIZE + 1))

  const pastEnd = await api('?tag=life&tag=Japan+&offset=' + matches.length)
  assert.equal(pastEnd.headers.get('X-Total-Count'), String(matches.length))
  assert.deepEqual(await pastEnd.json(), [])
})

test('photos API distinguishes no matches from a failed read without changing the array body', async (t) => {
  const read = t.mock.method(client, 'fetch', async () => ({
    tagsInUse, photos: [{ ...photo('first'), tagSlugs: ['life'] }],
  }))
  const empty = await api('?tag=unknown')
  assert.equal(empty.headers.get('X-Total-Count'), '0')
  assert.deepEqual(await empty.json(), [])

  read.mock.mockImplementation(async () => { throw new Error('Sanity unavailable') })
  const failed = await api('?tag=unknown')
  assert.equal(failed.headers.get('X-Total-Count'), null)
  assert.deepEqual(await failed.json(), [])
})

test('multi-tag URLs redirect temporarily, keeping only an unambiguous photo ID', async (t) => {
  const read = t.mock.method(client, 'fetch')
  const photoId = 'photo /?&+#'
  for (const [photoParam, expected] of [
    [photoId, '/gallery/all?photo=photo%20%2F%3F%26%2B%23'],
    [undefined, '/gallery/all'],
    [['one', 'two'], '/gallery/all'],
  ]) {
    await assert.rejects(page({ tag: ['life', 'Japan ', 'life'], photo: photoParam, ref: 'old' }),
      (error) => getRedirectStatusCodeFromError(error) === 307 && getURLFromRedirectError(error) === expected)
  }
  assert.equal(read.mock.callCount(), 0)
})

test('duplicate and empty tag parameters still resolve to one server-rendered filter', async (t) => {
  const first = photo('first')
  t.mock.method(client, 'fetch', async () => ({
    tagsInUse, photos: [
      { ...first, tagSlugs: ['Japan '] },
      { ...photo('second'), tagSlugs: ['Japan'] },
    ],
  }))
  const element = await page({ tag: ['Japan ', '', 'Japan '] })
  assert.deepEqual(element.props.activeTags, ['Japan '])
  assert.deepEqual(element.props.initialPhotos, [first])
  assert.equal(element.props.total, 1)
})

test('crawler rules cover tag parameters in either position while keeping the index crawlable', () => {
  const rules = robots().rules
  assert.deepEqual(rules.find(rule => rule.userAgent === 'Amazonbot').disallow, '/')
  const general = rules.find(rule => rule.userAgent === '*')
  assert.equal(general.allow, '/')
  assert.deepEqual(general.disallow, ['/gallery/all?tag=', '/gallery/all?*&tag='])
})

test('only gallery links opt out of default prefetch in all four entry points', () => {
  const slot = { _key: 'coast', photo: photo('coast'), gallery: { slug: 'coast', title: 'Coast' } }
  const cases = [
    [h(NotFound), { '/': 'default', '/gallery/all': 'false', '/copy': 'default' }],
    [h(FeaturedPhotos, { photos: [slot] }), { '/gallery/coast': 'false' }],
    [h(HeroCarousel, { slides: [slot], showMenu: false }), { '/gallery/coast': 'false' }],
    [h(PathnameContext.Provider, { value: '/' }, h(SiteNavList, {
      nav: SITE.nav, labels: SITE_FALLBACK.navLabels,
      subNav: [{ key: 'all', to: '/gallery/all', title: 'All Shots' },
        { key: 'coast', to: '/gallery/coast', title: 'Coast' }],
    })), {
      '/featured': 'default', '/gallery/all': 'false', '/gallery/coast': 'false', '/copy': 'default', '/bio': 'default',
    }],
  ]
  for (const [view, expected] of cases) {
    const document = JSDOM.fragment(renderToStaticMarkup(view))
    const links = [...document.querySelectorAll('a')]
    assert.deepEqual(Object.fromEntries(links.map(link =>
      [link.getAttribute('href'), link.dataset.prefetch])), expected)
  }
})

async function renderGallery(t, { address = '/gallery/all', ...overrides } = {}) {
  const { window } = new JSDOM('<main></main>', { url: new URL(address, 'https://example.test') })
  const { document, history, location } = window
  const previously = Object.getOwnPropertyDescriptors(globalThis)
  const globals = {
    window, document, IS_REACT_ACT_ENVIRONMENT: true,
    IntersectionObserver: class { observe() {} disconnect() {} },
  }
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  const scroll = t.mock.method(window, 'scrollTo', () => {})
  const requests = []
  t.mock.method(globalThis, 'fetch', (path) => {
    const { pathname, searchParams } = new URL(path, location.href)
    const { promise, resolve } = Promise.withResolvers()
    requests.push({
      pathname, tags: searchParams.getAll('tag'), offset: searchParams.get('offset'),
      async reply(photos, total, status = 200) {
        await act(async () => resolve(Response.json(photos, {
          status, headers: total === undefined ? {} : { 'X-Total-Count': String(total) },
        })))
      },
    })
    return promise
  })

  // Next reflects native history changes into its navigation contexts. Use the real hooks
  // with those contexts, without starting the App Router or fetching server components.
  const navigation = 'test:navigation'
  const subscribe = (listener) => {
    window.addEventListener(navigation, listener)
    window.addEventListener('popstate', listener)
    return () => {
      window.removeEventListener(navigation, listener)
      window.removeEventListener('popstate', listener)
    }
  }
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name].bind(history)
    history[name] = (...args) => {
      original(...args)
      window.dispatchEvent(new window.Event(navigation))
    }
  }
  function Router({ children }) {
    const href = useSyncExternalStore(subscribe, () => location.href)
    const url = new URL(href)
    return h(PathnameContext.Provider, { value: url.pathname },
      h(SearchParamsContext.Provider, { value: url.searchParams }, children))
  }

  const main = document.querySelector('main')
  const root = createRoot(main)
  let mounted = true
  const unmount = async () => {
    if (mounted) await act(async () => root.unmount())
    mounted = false
  }
  t.after(async () => {
    try {
      await unmount()
      window.close()
    } finally {
      for (const key of Object.keys(globals)) {
        if (previously[key]) Object.defineProperty(globalThis, key, previously[key])
        else delete globalThis[key]
      }
    }
  })
  const props = {
    initialPhotos: [photo('initial')], total: 1, tagsInUse, activeTags: [],
    deepLinked: null, siteTitle: 'Test portfolio', ...overrides,
  }
  const render = async (next = {}) => {
    await act(async () => root.render(h(Router, null, h(AllShotsView, { ...props, ...next }))))
  }
  await render()
  const button = (name) => [...main.querySelectorAll('button')].find(el => el.textContent === name)
  const click = async (name) => {
    const control = button(name)
    assert.ok(control, 'Missing button: ' + name)
    await act(async () => control.click())
  }
  return {
    button, click, history, location, main, render, requests, scroll, unmount, window,
    status: () => main.querySelector('[role=status]').textContent,
    shown: () => [...main.querySelectorAll('a[data-showcase-id]')].map(el => el.dataset.showcaseId),
    pressed: () => [...main.querySelectorAll('button[aria-pressed=true]')].map(el => el.textContent),
    moveHistory: async (path) => {
      await act(async () => {
        history.replaceState(null, '', path)
        window.dispatchEvent(new window.PopStateEvent('popstate'))
      })
    },
    openPhoto: async (id) => {
      const tile = main.querySelector('a[data-showcase-id="' + id + '"]')
      assert.ok(tile, 'Missing photo: ' + id)
      await act(async () => tile.click())
    },
  }
}

test('chips update the URL without adding entries, page a mixed selection, and clear to the server list', async (t) => {
  const gallery = await renderGallery(t, { address: '/gallery/all?ref=menu' })
  const { button, click, history, location, main, pressed, requests, scroll, shown, status } = gallery
  const group = main.querySelector('[role=group][aria-label="Filter photos"]')
  assert.ok(group)
  assert.equal(group.querySelector('a'), null)
  assert.equal(button('Japan').type, 'button')
  assert.equal(button('Japan').getAttribute('aria-pressed'), 'false')
  assert.equal(button('Clear'), undefined)
  const historyLength = history.length

  await click('Japan')
  assert.deepEqual(pressed(), ['Japan'])
  assert.equal(new URL(location.href).searchParams.get('tag'), 'Japan ')
  assert.equal(new URL(location.href).searchParams.get('ref'), 'menu')
  assert.deepEqual(shown(), ['initial'])
  assert.equal(status(), 'Loading photos…')
  assert.equal(scroll.mock.callCount(), 0)
  assert.deepEqual(requests[0].tags, ['Japan '])
  assert.equal(requests[0].pathname, '/api/photos')
  assert.equal(requests[0].offset, '0')
  await requests[0].reply([photo('japan')], 1)
  assert.equal(status(), 'Showing 1 of 1 photo')
  assert.deepEqual(scroll.mock.calls.map(call => call.arguments[0]), [{ top: 0 }])

  await click('Life')
  assert.deepEqual(pressed(), ['Life', 'Japan'])
  assert.deepEqual(new URL(location.href).searchParams.getAll('tag'), [])
  assert.equal(history.length, historyLength)
  assert.deepEqual(requests[1].tags, ['Japan ', 'life'])
  assert.equal(requests[1].offset, '0')
  await requests[1].reply([photo('mix-1')], 2)
  await click('Load more')
  assert.equal(button('Loading…').disabled, true)
  assert.deepEqual(requests[2].tags, ['Japan ', 'life'])
  assert.equal(requests[2].offset, '1')
  await requests[2].reply([photo('mix-2')], 2)
  assert.deepEqual(shown(), ['mix-1', 'mix-2'])
  assert.equal(status(), 'Showing 2 of 2 photos')
  assert.equal(button('Load more'), undefined)

  await click('Clear')
  assert.deepEqual(pressed(), [])
  assert.deepEqual(shown(), ['initial'])
  assert.equal(requests.length, 3)
  assert.equal(location.search, '?ref=menu')
})

test('filter failures roll back to the displayed selection; a zero count offers a reset button', async (t) => {
  const { button, click, location, main, pressed, requests, shown, status } = await renderGallery(t, {
    address: '/gallery/all?tag=life&ref=menu', activeTags: ['life'],
  })
  await click('Japan')
  await requests[0].reply([], undefined)
  assert.deepEqual(pressed(), ['Life'])
  assert.deepEqual(shown(), ['initial'])
  assert.equal(status(), 'Showing 1 of 1 photo')
  assert.equal(new URL(location.href).searchParams.get('tag'), 'life')
  assert.equal(new URL(location.href).searchParams.get('ref'), 'menu')

  await click('Japan')
  await requests[1].reply([], 0)
  assert.match(main.textContent, /No photos here/)
  assert.equal(button('Show all shots').type, 'button')
  await click('Show all shots')
  assert.equal(requests[2].offset, '0')
  assert.deepEqual(requests[2].tags, [])
  await requests[2].reply([photo('all')], 1)
  assert.deepEqual(shown(), ['all'])
  assert.deepEqual(pressed(), [])
})

test('an older response for the same tag cannot replace the newer list after paging', async (t) => {
  const { click, pressed, requests, shown, status } = await renderGallery(t)
  await click('Life')
  await click('Life')
  assert.deepEqual(pressed(), [])
  assert.equal(requests.length, 1)
  await click('Life')
  await requests[1].reply([photo('new-first')], 2)
  await click('Load more')
  await requests[2].reply([photo('new-last')], 2)
  await requests[0].reply([photo('stale-first')], 3)
  assert.deepEqual(shown(), ['new-first', 'new-last'])
  assert.equal(status(), 'Showing 2 of 2 photos')
})

test('a late page is discarded after the filter changes, and a failed page remains retryable', async (t) => {
  const { click, requests, shown, status } = await renderGallery(t, { total: 3 })
  await click('Load more')
  await click('Life')
  await requests[1].reply([photo('life-first')], 2)
  await requests[0].reply([photo('stale-page')], 3)
  assert.deepEqual(shown(), ['life-first'])

  await click('Load more')
  await requests[2].reply([], 2, 503)
  assert.deepEqual(shown(), ['life-first'])
  await click('Load more')
  assert.equal(requests[3].offset, '1')
  assert.deepEqual(requests[3].tags, ['life'])
  await requests[3].reply([photo('life-last')], 2)
  assert.equal(status(), 'Showing 2 of 2 photos')
})

test('the URL reconciles cached server props and same-page history without following history off-page', async (t) => {
  const { moveHistory, pressed, requests, shown } = await renderGallery(t, { address: '/gallery/all?tag=life' })
  assert.deepEqual(pressed(), ['Life'])
  assert.deepEqual(requests[0].tags, ['life'])
  await requests[0].reply([photo('life-first')], 1)

  await moveHistory('/gallery/all')
  assert.deepEqual(pressed(), [])
  assert.deepEqual(shown(), ['initial'])
  assert.equal(requests.length, 1)

  await moveHistory('/gallery/all?tag=Japan+')
  assert.deepEqual(requests[1].tags, ['Japan '])
  await requests[1].reply([photo('japan-first')], 1)
  await moveHistory('/copy?tag=life')
  assert.deepEqual(pressed(), ['Japan'])
  assert.equal(requests.length, 2)
})

test('stale filter failures cannot rewrite the URL after a server render or unmount', async (t) => {
  const { click, location, moveHistory, pressed, render, requests, shown, unmount } = await renderGallery(t)
  await click('Life')
  await moveHistory('/gallery/all?tag=Japan+')
  await render({ activeTags: ['Japan '], initialPhotos: [photo('served-japan')] })
  await requests[0].reply([], undefined)
  await requests[1].reply([], undefined)
  assert.deepEqual(shown(), ['served-japan'])
  assert.deepEqual(pressed(), ['Japan'])
  assert.equal(new URL(location.href).searchParams.get('tag'), 'Japan ')

  await click('Life')
  await unmount()
  await moveHistory('/copy?ref=gallery')
  await requests[2].reply([], undefined)
  assert.equal(location.pathname + location.search, '/copy?ref=gallery')
})

test('opening and closing a photo preserves a mix and its scroll, but changing that mix drops the photo and old scroll', async (t) => {
  const { click, location, openPhoto, pressed, requests, scroll, window } = await renderGallery(t)
  await click('Japan')
  await requests[0].reply([photo('japan')], 1)
  await click('Life')
  await requests[1].reply([photo('mix')], 1)

  const setScroll = () => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 440 })
    window.dispatchEvent(new window.Event('scroll'))
  }
  setScroll()
  await openPhoto('mix')
  assert.equal(new URL(location.href).searchParams.get('photo'), 'mix')
  await click('Close mix')
  assert.deepEqual(pressed(), ['Life', 'Japan'])
  assert.equal(requests.length, 2)
  assert.deepEqual(scroll.mock.calls.at(-1).arguments[0], { top: 440 })

  setScroll()
  await openPhoto('mix')
  scroll.mock.resetCalls()
  await click('Japan')
  assert.equal(new URL(location.href).searchParams.has('photo'), false)
  assert.equal(new URL(location.href).searchParams.get('tag'), 'life')
  assert.equal(scroll.mock.callCount(), 0)
  await requests[2].reply([photo('life')], 1)
  assert.deepEqual(scroll.mock.calls.map(call => call.arguments[0]), [{ top: 0 }])
})
