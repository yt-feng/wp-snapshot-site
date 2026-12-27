import { setTimeout as delay } from 'node:timers/promises'
import { config } from './settings.mjs'
import { writeFile } from 'node:fs/promises'
import { syncDirectory } from './directory.mjs'
import { profiles } from './profiles.mjs'
import { sha, pool, origin, remote, source } from './io.mjs'
import { putContent, resources } from './files.mjs'
import { alias, renderPage } from './page.mjs'

const publish = !!process.env.PUBLISH_TOKEN
export let phase = 'read current release'
async function readOnce() {
  const seeds = new Map(), revisions = {}
  const directory = await syncDirectory(async (url) => {
    const path = new URL(url).href.slice(origin.length)
    const {body,status,headers} = await source(path)
    if(status!==200) throw Error("Source HTTP "+status)
    if (path.endsWith('/')) seeds.set(path,body.toString())
    if (path.endsWith('.xml')) revisions[path]=sha(body)
    return new Response(body,{status,headers})
  })
  const bios = config.team ? profiles(seeds.get(config.team)) : {}
  for (const p of directory.team) {
    if (!bios[p.name]) throw Error('Biography mismatch '+p.name)
    p.bio=bios[p.name]
  }
  for (const item of [...directory.articles,...directory.partners,...directory.team]) item.image=new URL(item.image).pathname
  const stamp = sha(JSON.stringify([directory,Object.keys(revisions).sort().map(k=>revisions[k])]))
  return {directory,seeds,stamp}
}

export async function readIndexes() {
  // Retry only the read-only phase. A fresh attempt must validate as one snapshot.
  for(let attempt=0; ;attempt++) {
    try { return await readOnce() }
    catch (error) {
      if (attempt>=2 || /^Source HTTP (401|403|404)$/.test(error.message)) throw error
      await delay(3000 * 2**attempt)
    }
  }
}

export async function build({fullCheck=false,rebuild=false}={}) {
  const old = publish ? await remote('manifest') : {}
  const previous = old.files || {}
  const known = new Set(Object.values(previous).map(x=>x.hash))
  const start = Date.now()
  phase='load WordPress indexes'
  const {directory,seeds,stamp}=await readIndexes()
  const age=start-Date.parse(old.builtAt || 0)
  const full = !old.builtAt || !old.recheckedAt || rebuild || fullCheck || age > 23*3600000 || stamp!==old.stamp
  let next
  if (!full) {
    next={ ...old }
  } else {
    phase='render static pages'
    const files = {}, required = new Set()
    const todo=new Set([...directory.entries.map(row=>row.path),...config.extras])
    const titles=new Map(), search=new Map()
    const completed = new Set()
    while(todo.size>completed.size) {
      const batch=[...todo].filter(p=>!completed.has(p))
      if(todo.size>2000) throw Error('Unexpected number of source links')
      await pool(batch,6,async path=>{
        completed.add(path)
        if (alias.has(path)) {
          todo.add(alias.get(path))
          return
        }
        let raw=seeds.get(path)
        if (!raw) {
          const response=await source(path)
          if(response.status!==200) throw Error('Source HTTP '+response.status)
          raw=response.body.toString()
        }
        const {body,title,links,assets,searchable}=renderPage(raw,path)
        if (!/\/page\/\d+\/$/.test(path)) search.set(path,searchable)
        for(const child of links) todo.add(child)
        for(const child of assets) required.add(child)
        titles.set(path,title)
        files[path]=await putContent(Buffer.from(body),'text/html; charset=utf-8',known)
      })
    }
    for (const [key,target] of alias) if(files[target]) files[key]=files[target]
    const entries = new Map(directory.entries.map(row=>[row.path,row]))
    for (const [path,title] of [...titles].sort()) {
      if (!entries.has(path) && !/\/page\/\d+\/$/.test(path)) {
        entries.set(path,{path,title,group:config.sections.some(p=>path.startsWith(p))?config.sectionLabel:config.groups.category||config.fallback})
      }
    }
    directory.entries=[...entries.values()]
    const textIndex=JSON.stringify(Object.fromEntries([...search].sort()))
    files[config.index]=await putContent(Buffer.from(textIndex),'application/json; charset=utf-8',known)
    for(const item of [...directory.articles,...directory.partners,...directory.team]) required.add(item.image)
    const recheck = !old.recheckedAt || start-Date.parse(old.recheckedAt)>23*3600000 || fullCheck
    phase='validate dependencies and upload new assets'
    const missing=await resources(required,previous,files,recheck)
    if (missing.length) {
      throw Error('Refusing to publish incomplete content')
    }
    next={files,directory,stamp,builtAt:new Date().toISOString(),recheckedAt:recheck?new Date().toISOString():old.recheckedAt}
  }
  next.updatedAt=new Date().toISOString()
  next.parent=old.updatedAt || null
  const keys=Object.keys(next.files)
  phase='validate release'
  if (!next.files['/'] || !next.directory.entries.every(item=>next.files[item.path]) ||
      keys.length < Object.keys(previous).length*.80) throw Error('Incomplete site')
  if (publish) {
    phase='commit site manifest'
    await remote('manifest',Buffer.from(JSON.stringify(next)))
    phase='confirm committed revision'
    const check=await remote('manifest')
    if (check.updatedAt!==next.updatedAt) throw Error('Published revision mismatch')
  } else await writeFile('output/manifest.json',JSON.stringify(next))
  return next
}
