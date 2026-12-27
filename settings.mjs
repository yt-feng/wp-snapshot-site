function required(value) {
  if (!value) throw Error('Invalid site settings')
}
function https(value) {
  const url=new URL(value)
  required(url.protocol==='https:' && url.origin===value && !url.port && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname))
  return value
}
function path(p) {
  required(typeof p==='string' && /^\/(?!\/)[a-z\d_./%-]*$/i.test(p) &&
    new URL(p,'https://example.org').pathname===p && !/%(?:00|2f|5c)/i.test(p))
  return p
}
function fields(object, names) {
  required(object && typeof object==='object' && !Array.isArray(object))
  for (const key of Object.keys(object)) required(names.includes(key))
}
function string(value) {
  required(typeof value==='string' && value.length<=512 && !/[\x00-\x1f<>]/.test(value))
  return value
}
function id(value) { required(/^[a-z][a-z0-9_-]*$/i.test(string(value))) }
function relative(value) { required(/^[a-z0-9_./-]+$/i.test(string(value))) }
export function validate(data) {
  const defaults={
    groups:{page:'Pages',post:'Posts'},fallback:'Other',extras:[],aliases:{},sections:[],
    sectionLabel:'Pages',home:'/',directory:'/',index:'/search.json',words:{},
    fetchTitles:false,titleSuffixes:[],styles:[],scripts:[],downloadClass:'file-label',
    relocate:[],css:{},checks:[{path:'/'}],partners:false
  }
  fields(data,[...Object.keys(defaults),'source','target','team','articles','contact','collection','header'])
  const c={...defaults,...data}
  required(https(c.source)!==https(c.target))
  for (const p of [c.home,c.directory,c.index,...c.extras,...c.sections]) path(p)
  for (const key of ['team','articles','collection']) if (c[key]) path(c[key])
  for (const [alias,target] of Object.entries(c.aliases)) { path(alias); path(target); required(alias!==target) }
  for (const [key,label] of [...Object.entries(c.words),...Object.entries(c.groups)]) { id(key); string(label) }
  for (const value of [c.sectionLabel,c.fallback,...c.titleSuffixes]) string(value)
  for (const value of [c.fetchTitles,c.partners]) required(typeof value==='boolean')
  for (const p of [...c.scripts,...c.styles]) {
    path(p.split('?')[0])
    required(/\.(?:css|js)(?:\?v=[a-z0-9.-]+)?$/i.test(p))
  }
  id(c.downloadClass)
  if (c.contact) required(/^[a-z0-9._+-]+@[a-z0-9.-]+$/i.test(c.contact))
  if (c.header) {
    const h=c.header
    fields(h,['id','icon','lang','titles','badgeClass','links'])
    id(h.id); id(h.lang); id(h.badgeClass); path(h.icon)
    required(Array.isArray(h.titles) && h.titles.length===3)
    h.titles.forEach(string)
    for(const [key,value] of Object.entries(h.links)) { path(key); string(value) }
  }
  for(const [host,from,start,end,to] of c.relocate) {
    required(/^[a-z0-9.-]+$/i.test(host))
    path(from); path(to); relative(start); relative(end)
  }
  for(const [file,policy] of Object.entries(c.css)) {
    path(file)
    fields(policy,['removeWoff','removeImages','fallbacks'])
    policy.removeWoff.forEach(relative)
    policy.removeImages.forEach(relative)
    for (const [name,[url,width]] of Object.entries(policy.fallbacks)) {
      relative(name); path(url); required(Number.isInteger(width) && width>0 && width<=4096)
    }
  }
  required(Array.isArray(c.checks) && c.checks.length>0 && c.checks.length<=100)
  for (const item of c.checks) {
    fields(item,['path','words','team','directory','overrides'])
    path(item.path)
    for (const word of item.words||[]) string(word)
    for (const [key,p] of Object.entries(item.overrides||{})) { path(key); path(p) }
    for (const key of ['directory','team']) if (key in item) required(typeof item[key]==='boolean')
  }
  return c
}
export const config=validate(JSON.parse(process.env.SITE_SETTINGS))
export const origin=config.source, site=config.target
export const host=new URL(origin).hostname
export const hostPattern='(?:www\\.)?'+host.replaceAll('.','\\.')
export const endpoint=process.env.PUBLISH_ORIGIN?https(process.env.PUBLISH_ORIGIN):undefined
