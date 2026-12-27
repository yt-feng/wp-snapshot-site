// Read the public WordPress indexes used by the full-site build.
import { config,origin } from './settings.mjs'
import { pool } from './io.mjs'
const groups=config.groups

function requireData(value, what) {
  if (!value) throw new Error('Missing or invalid ' + what)
  return value
}

const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' }
function text(value = '') {
  return value.replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (raw, key) => {
    if (key[0] !== '#') return Object.hasOwn(entities, key) ? entities[key] : raw
    return String.fromCodePoint(Number(key.slice(1).replace(/^x/i, '0x')))
  }).replace(/\s+/g, ' ').trim()
}

function attribute(tag, name) {
  return text(tag?.match(new RegExp('\\s' + name + '=["\']([^"\']*)["\']', 'i'))?.[1])
}

function localPath(value) {
  if (!value || !(value.startsWith('/') || value.startsWith(origin + '/'))) return
  const url = new URL(value, origin)
  if (url.origin !== origin || url.username || url.password || url.search || url.hash) return
  return url.pathname
}

function publicPath(value) {
  const path = localPath(value)
  const decoded = path && decodeURIComponent(path)
  if (!decoded || !/^\/(?:[\p{L}\p{N}_-]+\/)*$/u.test(decoded)) return
  if (/^\/(?:wp-|admin\b|private\b|login\b)/i.test(decoded)) return
  return path
}

function image(tag) {
  const path = localPath(attribute(tag, 'src'))
  requireData(path && /^\/wp-content\/uploads\/.+\.(?:png|jpe?g|webp|avif|gif|svg)$/i.test(path), 'image')
  return origin + path
}

function locations(xml, element) {
  const values = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map(match => text(match[1]))
  const rows = xml.match(new RegExp('<' + element + '>', 'gi'))
  const close = element === 'url' ? '</urlset>' : '</sitemapindex>'
  requireData(values.length && values.length === rows?.length && xml.includes(close), 'sitemap')
  return values
}

async function sitemap(read) {
  const index = locations(await read('/sitemap_index.xml'), 'sitemap')
  const files = index.map(url => {
    const path = localPath(url)
    const type = requireData(path?.match(/^\/([\w-]+)-sitemap\d*\.xml$/)?.[1], 'sitemap URL')
    return { path, type }
  })
  for (const type of Object.keys(groups)) requireData(files.some(f => f.type === type), type + ' sitemap')
  const lists = new Array(files.length)
  await pool(files.keys(), 2, async i => {
    const file=files[i]
    const paths = locations(await read(file.path), 'url')
    const group = Object.hasOwn(groups, file.type) ? groups[file.type] : config.fallback
    lists[i]=paths.map(url => [requireData(publicPath(url), 'page URL'), group])
  })
  const pages = new Map(lists.flat())
  requireData(pages.has('/'), 'home page')
  return pages
}

async function titles(request) {
  const base = '/wp-json/wp/v2/search?per_page=100&_fields=title,url,subtype'
  const first = await request(base)
  const count = Number(first.headers.get('x-wp-totalpages'))
  requireData(Number.isInteger(count) && count > 0, 'search pagination')
  const results = new Map()
  for (let page = 1; page <= count; page++) {
    const response = page === 1 ? first : await request(base + '&page=' + page)
    const rows = await response.json()
    requireData(Array.isArray(rows) && rows.length, 'search results')
    for (const row of rows) {
      if (row.subtype !== 'post' && row.subtype !== 'page') continue
      const path = publicPath(row.url)
      if (path && row.title) results.set(path, text(row.title))
    }
  }
  return results
}

// Prefer menu labels, then a readable slug when a custom type is absent from WP search.
function slugTitle(path) {
  const names = config.words
  return decodeURIComponent(path.split('/').at(-2)).split('-')
    .map(word => Object.hasOwn(names, word) ? names[word] : word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

function navigation(home, pages, labels) {
  const services = new Map()
  for (const [, anchor, body] of home.matchAll(/(<a\s[^>]*>)([\s\S]*?)<\/a>/gi)) {
    if (!body.includes('pxl-menu-item-text') && !config.sections.some(p=>anchor.includes(p.slice(0,-1)))) continue
    const path = publicPath(attribute(anchor, 'href'))
    if (!path) continue
    const title = text(body)
    if (!title) continue
    if (body.includes('pxl-menu-item-text')) {
      labels.set(path, title)
      if (config.collection && path.startsWith(config.collection) && /^[^/]+\/$/.test(path.slice(config.collection.length))) services.set(path, { path, title })
    } else if (config.sections.some(p=>path.startsWith(p))) {
      pages.set(path, config.sectionLabel)
      labels.set(path, title)
    }
  }
  if(config.collection) requireData(services.size, 'section menu')
  return [...services.values()]
}

function teamMembers(html) {
  const cards = html.split(/<div\s+class=["']pxl-grid-item\s/).slice(1)
  requireData(cards.length && cards.length === html.match(/class=["']pxl-item--position["']/g)?.length, 'team cards')
  return cards.map(card => ({
    name: requireData(text(card.match(/<h3[^>]*class=["']pxl-item--title["'][^>]*>([\s\S]*?)<\/h3>/)?.[1]), 'member'),
    role: requireData(text(card.match(/class=["']pxl-item--position["'][^>]*>([\s\S]*?)<\/div>/)?.[1]), 'role'),
    image: image(card.match(/<img\s[^>]*>/)?.[0])
  }))
}

function latest(html) {
  const posts = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].slice(0, 3)
  requireData(posts.length === 3, 'latest articles')
  return posts.map(([, post]) => {
    const link = post.match(/class=["']post-title["'][^>]*>\s*(<a\s[^>]*>)([\s\S]*?)<\/a>/)
    const day = text(post.match(/class=["']date-day["']>([^<]*)</)?.[1])
    const month = text(post.match(/class=["']date-month["']>([^<]*)</)?.[1])
    requireData(day && month, 'article date')
    return {
      path: requireData(publicPath(attribute(link?.[1], 'href')), 'article URL'),
      title: requireData(text(link?.[2]), 'article title'),
      image: image(post.match(/<img\s[^>]*>/)?.[0]),
      date: day + ' ' + month
    }
  })
}

function logos(home) {
  const gallery = home.match(/\bpxl-client-carousel\s[\s\S]*?<\/section>/)?.[0]
  const partners = new Map()
  for (const [tag] of requireData(gallery, 'partner gallery').matchAll(/<img\s[^>]*>/gi)) {
    const src = image(tag)
    partners.set(src, { name: requireData(attribute(tag, 'alt'), 'partner name'), image: src })
  }
  requireData(partners.size, 'partners')
  return [...partners.values()]
}

export async function syncDirectory(get = fetch) {
  async function request(path) {
    const response = await get(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    return response
  }
  const read = async path => (await request(path)).text()
  const pages=await sitemap(read)
  const labels=config.fetchTitles ? await titles(request) : new Map()
  const [home, teamHTML, news] = await Promise.all([
    read('/'),
    config.team ? read(config.team) : '', config.articles ? read(config.articles) : ''
  ])
  const services = navigation(home, pages, labels)
  const team = config.team ? teamMembers(teamHTML) : []
  const articles = config.articles ? latest(news) : []
  const partners = config.partners ? logos(home) : []
  const entries = [...pages].map(([path, group]) => ({ path, title: labels.get(path) || slugTitle(path), group }))
  return { entries, services, team, articles, partners }
}
