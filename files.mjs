import {origin, site as destination, hostPattern} from './settings.mjs'
import {dynamicAssets, fixTheme} from './dynamic.mjs'
import { writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { sha, remote, source, collect, pool, staging } from './io.mjs'

export function localize(s) {
  return s.replace(new RegExp('(?:https?:)?//'+hostPattern+'(?=/|["\\x27\\s?#<)]|$)','gi'), destination)
    .replace(new RegExp('https?:\\\\/\\\\/'+hostPattern+'(?=\\\\/|["\\x27])','gi'),destination.replaceAll('/','\\/'))
    .replace(new RegExp('https?%3a%2f%2f'+hostPattern+'\\b','gi'),encodeURIComponent(destination))
}
const inFlight = new Map()
export async function putContent(data, type, known = new Set()) {
  const compressed = /^(text\/|application\/(?:json|javascript|x-javascript))/.test(type)
  if (compressed) data = gzipSync(data,{level:6})
  const hash = sha(data)
  const record = {hash,type,size:data.length,...(compressed?{gzip:true}:{})}
  if (known.has(hash)) return record
  if (!inFlight.has(hash)) inFlight.set(hash,(async()=>{
    const path = staging + '/' + hash
    if (process.env.PUBLISH_TOKEN) await remote(hash, data)
    else await writeFile(path + '.out',data)
  })())
  await inFlight.get(hash)
  return record
}

export async function resources(required, previous, files, recheck) {
  const known = new Set(Object.values(previous).map(x=>x.hash))
  const missing = []

  const seen = new Set()
  // Nested CSS imports may add files while workers are already running.
  while (required.size > seen.size) {
    const todo = [...required].filter(x=>!seen.has(x))
    await pool(todo,9, async path=>{
      seen.add(path)
      const prior = previous[path]
      if (prior && !recheck) {
        files[path] = prior
        for(const child of prior.children||[]) required.add(child)
        return
      }
      let target=path
      let result=await source(target)
      if ([301,302].includes(result.status)) {
        const next=new URL(result.headers.get('location'),origin+path)
        if(next.origin===origin && /^\/wp-(content|includes)\//.test(next.pathname)){
          target=next.pathname
          result=await source(target)
        }
      }
      const {status,headers}=result
      const type = headers.get('content-type') || 'application/octet-stream'
      if(status!==200 || type.startsWith('text/html') || !result.body.length) {
        missing.push({path,status})
        return
      }
      let bytes=result.body, children=[]
      if (/\.pdf$/i.test(path) && !bytes.subarray(0,1024).includes('%PDF-')) throw Error('Invalid PDF ' + path)
      if (/\.(css|m?js)$/i.test(path)) {
        const body = fixTheme(path, localize(bytes.toString()))
        if (/\.css$/i.test(path)) {
          children=[...collect(body,path)]
        }
        children.push(...dynamicAssets(path,body))
        for(const child of children) required.add(child)
        bytes=Buffer.from(body)
      }
      const contentType = /\.css$/i.test(path)? 'text/css; charset=utf-8' :
        /\.m?js$/i.test(path)? 'application/javascript; charset=utf-8' :
        /\.pdf$/i.test(path)? 'application/pdf' : type
      files[path]={...await putContent(bytes,contentType,known),...(children.length ? {children}:{})}
    })
  }
  return missing
}
