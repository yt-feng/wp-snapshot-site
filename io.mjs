import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import {origin, site, endpoint, hostPattern} from './settings.mjs'
export {origin, site}
export const sha = data => createHash('sha256').update(data).digest('hex')
export const staging = 'output'
if (!process.env.PUBLISH_TOKEN) await mkdir(staging, {recursive:true})

export async function pool(values, limit, fn) {
  const it = values[Symbol.iterator]()
  await Promise.all(Array.from({length: limit}, async () => {
    for (let cursor; !(cursor=it.next()).done;) await fn(cursor.value)
  }))
}

async function request(url, options = {}) {
  for (let attempt=0; ; attempt++) {
    try {
      const res = await fetch(url, { ...options, redirect:'manual', signal:AbortSignal.timeout(50000) })
      const body = Buffer.from(await res.arrayBuffer())
      if (res.status >= 500 || res.status === 429) throw Error('HTTP ' + res.status)
      return {status:res.status, headers:res.headers, body}
    } catch (err) {
      if (attempt===3) throw Error('Network request failed')
      await delay(1200 * 2 ** attempt)
    }
  }
}

export async function remote(key, body) {
  if (!process.env.PUBLISH_TOKEN || !endpoint || !/^(manifest|[a-f0-9]{64})$/.test(key)) throw Error('Publication settings missing')
  const res = await request(endpoint + '/_publish/' + key, {
    method:body ? 'PUT':'GET', headers:{ authorization:'Bearer ' + process.env.PUBLISH_TOKEN }, body
  })
  if (res.status !== (body ? 204:200)) throw Error('Publication HTTP '+res.status)
  return body ? null : JSON.parse(res.body)
}

export async function source(path) {
  const url = new URL(path, origin)
  if (url.origin !== origin || url.username || url.password || !path.startsWith('/')) throw Error('Non-public path')
  return request(url)
}

export function publicAsset(raw, base='/') {
  try {
    const url = new URL(raw, origin + base)
    if (url.origin !== origin || !/^\/wp-(?:content|includes)\/.+\.(?:png|svg|jpe?g|gif|avif|webp|ico|mp4|webm|mp3|mov|pdf|docx?|xlsx?|pptx?|zip|css|m?js|woff2?|ttf|otf|eot)$/i.test(url.pathname)) return
    return url.pathname
  } catch {}
}
export function collect(text, base='/') {
  const list = new Set()
  const targetPattern = new URL(site).hostname.replaceAll('.', '\\.')
  text = text.replaceAll('\\/', '/').replaceAll('&quot;', '"')
    .replace(new RegExp('https?://(?:'+hostPattern+'|'+targetPattern+')(?=/)','gi'),'')
    .replace(/(?:https?:)?\/\/[a-z0-9.-]+\/wp-(?:content|includes)\/[^\s"'()\\<>]+/gi,'')
  for (const m of text.matchAll(/\/wp-(?:content|includes)\/[^\s"'()\\?<>{}#&,;]+(?:\([0-9]+\)[^\s"'()\\?<>{}#&,;]*)?/gi)) {
    const path = publicAsset(m[0])
    if (path) list.add(path)
  }
  for (const m of text.matchAll(/url\(\s*["']?([^()'"\s]+)["']?\s*\)/gi)) {
    const path = publicAsset(m[1],base)
    if(path) list.add(path)
  }
  return list
}
