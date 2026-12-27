import { setTimeout as delay } from 'node:timers/promises'
import { config, site, hostPattern } from './settings.mjs'
import {pool} from './io.mjs'

export async function verify(manifest) {
  await pool(config.checks, 6, async check => {
    for (let i=0; i<4; i++) {
      try {
        const response=await fetch(site+check.path, {
          redirect:'manual', signal:AbortSignal.timeout(45000)
        })
        const body=await response.text()
        if (response.status!==200 || !response.headers.get('x-robots-tag')?.includes('noindex') ||
            !/<title>[^<]+<\/title>/i.test(body) || !/<\/body>/i.test(body) ||
            new RegExp('(?:https?:)?//'+hostPattern+'\\b','i').test(body))
          throw Error('Invalid response')
        for (const word of check.words||[]) if (!body.includes(word)) throw Error('Missing page content')
        if(check.directory) for(const entry of manifest.directory.entries) {
          const link=check.overrides?.[entry.path]||entry.path
          if(!body.includes('href="'+link+'"')) throw Error('Missing directory entry')
        }
        if(check.team) for(const person of manifest.directory.team)
          if(!body.includes(person.name.replaceAll('&','&amp;'))) throw Error('Incomplete roster')
        return
      } catch {
        if (i===3) throw Error('Site verification failed')
        await delay(3000*(i+1))
      }
    }
  })
}
