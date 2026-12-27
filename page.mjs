import {config,host,hostPattern} from './settings.mjs'
import { load } from 'cheerio'
import { origin, collect, publicAsset } from './io.mjs'
import { localize } from './files.mjs'

export const alias = new Map(Object.entries(config.aliases))
function slug(path) {
  let value
  try { value=decodeURIComponent(path) } catch { return }
  return /^(?:\/[\p{L}\p{M}\p{N}_-]+)*\/?$/u.test(value) &&
    !/^\/(?:cdn-cgi|wp-|admin\b|private\b|login\b|_)/i.test(value)
}

const clean = s => s.replace(/\s+/g,' ').trim()
const stripDomain = raw => raw.replace(new RegExp('^(https?:)?//'+hostPattern+'(?=/|$)','i'),'')
function banner($) {
  const h=config.header
  if(!h) return
  const bar=$('<div>').attr('id',h.id)
  const title=$('<a href="/">')
  const label=$('<span>').attr('lang',h.lang)
  label.append($('<b>').text(h.titles[0]),$('<small>').text(h.titles[1]))
  title.append($('<img width="36" height="36" alt="">').attr('src',h.icon),label,
    $('<span>').attr('class',h.badgeClass).text(h.titles[2]))
  bar.append(title)
  for (const [url,value] of Object.entries(h.links)) bar.append($('<a>').attr('href',url).text(value))
  $('body').prepend(bar)
}

export function renderPage(html, path) {
  if (!/<\/html>/i.test(html) || !/<title>[^<]+<\/title>/i.test(html)) throw Error('Incomplete page ' + path)
  const $ = load(html)
  const links = new Set()
  let title = clean($('title').text())
  for (const suffix of config.titleSuffixes) {
    const pos=title.toLowerCase().indexOf(suffix.toLowerCase())
    if (pos>0 && /[-|–]\s*$/.test(title.slice(0,pos))) title=title.slice(0,pos).replace(/\s*[-|–]\s*$/,'')
  }
  const short = clean($('#pxl-page-title-elementor h1,#pxl-main h1').first().text()) || title
  if (!title || !$('body').length || !clean($('body').text())) throw Error('Empty page '+path)

  // No analytics, domain-bound reCAPTCHA, WordPress pings, speculative loads or remote form submissions.
  $('base,meta[http-equiv="refresh" i],meta[name="robots"],link[rel="pingback"],link[rel="alternate"],link[rel="shortlink"],link[rel="https://api.w.org/"],script[type="speculationrules"],#wp-emoji-settings,script[id^="wp-emoji"],script[id^="contact-form-7"],script[id^="cf7mls"],script[id^="nbcpf-countryFlag"],script[id^="wpcf7-recaptcha"],#google-recaptcha-js,iframe[src*="googletagmanager"],noscript:contains("googletagmanager")').remove()
  $('script').each((_,el)=>{
    const s=$(el)
    const src=s.attr('src')
    if ((src && !publicAsset(src,path) && !/^\/cdn-cgi\/scripts\/[a-f0-9]+\/cloudflare-static\/email-decode\.min\.js$/.test(src)) || /\b(?:wp-emoji-settings|gtag|wpcf7mailsent|googletagmanager|fbq)\b/.test(s.text())) s.remove()
  })
  if (config.contact) $('form.wpcf7-form').attr('action','mailto:'+config.contact).attr('enctype','text/plain')
    .find('input[name^="_wpcf7"]').remove()
  else $('form.wpcf7-form').removeAttr('action').find('input,button').attr('disabled','')
  $('form').has('input[name=s]').attr('action',config.directory).attr('method','get')
  $('head').append('<meta name="robots" content="noindex,nofollow,noarchive">')
  for (const url of config.styles) $('head').append($('<link rel="stylesheet">').attr('href',url))
  for (const url of config.scripts) $('head').append($('<script defer></script>').attr('src',url))
  banner($)
  // Some blocks only have a hidden PDF viewer with no fallback link.
  $('object[data]').each((_,el)=>{
    const node=$(el), url=node.attr('data')
    if (!/\.pdf(?:$|[?#])/i.test(url)) return
    const parent=node.parent()
    if (!parent.find('a').toArray().some(a=>$(a).attr('href')===url)) {
      node.after($('<a class="wp-block-file__button" download>Download PDF</a>').attr('href',url))
    }
  })
  $('a[download],a.wp-block-file__button').each((_,el)=>{
    const node=$(el), url=node.attr('href')||''
    if (/\.pdf$/i.test(url) && /^(?:download|download pdf)$/i.test(clean(node.text()))) {
      const label=decodeURIComponent(url.split('/').pop()).replace(/\.pdf$/i,'').replace(/[_-]+/g,' ')
      node.attr('aria-label','Download '+label).attr('title',label)
      if(!clean(node.parent().clone().find('a,object').remove().end().text()) && node.parent().find('a').length===1) {
        node.before($('<span>').attr('class',config.downloadClass).text(label))
      }
    }
  })

  // Turn AJAX-only page controls into regular links. WordPress archive URLs contain full HTML.
  const parent=path.replace(/page\/\d+\/$/,'')
  const archive=n=>n===1 ? parent : parent+'page/'+n+'/'
  $('.pxl-pagination-wrap.ajax').removeClass('ajax')
  $('.pxl-grid-pagination a[href^="#"]').each((_,el)=>{
    const page=Number($(el).attr('href').slice(1))
    if(Number.isInteger(page)&&page>0) { extend(page); $(el).attr('href',archive(page)) }
  })
  function extend(max) {
    if (max>500) throw Error('Unexpected pagination on '+path)
    for(let n=2;n<=max;n++) links.add(archive(n))
  }
  $('[data-max-pages][data-next-link]').each((_,el)=>{
    const next=stripDomain($(el).attr('data-next-link'))
    if(next.startsWith(parent+'page/')) extend(+$(el).attr('data-max-pages'))
  })
  $('a[href],area[href]').each((_,el)=>{
    const a=$(el)
    if (config.header && a.closest("#"+config.header.id).length) return
    let value=a.attr('href').trim()
    if (!value || value.startsWith('/cdn-cgi/') || /^(?:#|javascript:|mailto:|tel:)/i.test(value)) return
    let url
    try { url=new URL(value,origin+path) } catch { return }
    for(const [domain,prefix,begin,end,dir] of config.relocate) {
      const file=url.pathname.split('/').pop()
      if(url.hostname===domain && url.pathname.startsWith(prefix) && file.startsWith(begin) && file.endsWith(end))
        url=new URL(dir+file,origin)
    }
    if (!/^https?:$/.test(url.protocol) || ![host,'www.'+host].includes(url.hostname)) return
    let dest=url.pathname
    if (slug(dest)) {
      if(!dest.endsWith('/')) dest+='/'
      dest=alias.get(dest)||dest
      if (dest==='/' && !url.search) dest=config.home
      else if (dest!=='/') {
        links.add(dest)
        if (a.hasClass('page-numbers') && dest.startsWith(parent+'page/')) extend(Number(dest.split('/').at(-2)))
      }
    }
    a.attr('href',dest+url.search+url.hash)
  })
  const body = localize($.html())
  if (new RegExp('(?:https?:)?//'+hostPattern+'\\b','i').test(body)) throw Error('Unconverted reference')
  const assets=collect(body,path)
  $('[src],[href],object[data],[poster]').each((_,el)=>{
    for (const attr of ['href','src','data','poster']) {
      const raw=$(el).attr(attr)
      if(!raw) continue
      const asset=publicAsset(raw,path)
      if(asset) assets.add(asset)
    }
  })
  const article=($('#pxl-main').length?$('#pxl-main'):$('body')).clone()
  if (config.header) article.find('#'+config.header.id).remove()
  article.find('script,style,form,nav,noscript,footer,header,aside,svg,.pxl-page-popup,#pxl-sidebar-area,.sidebar,.pxl-sidebar-area,.pxl-post-navigation').remove()
  const searchable=clean(article.text()).toLowerCase()
  return { body, title:short, links, assets, searchable }
}
