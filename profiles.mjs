// Build-time only. The Worker receives plain text in the directory snapshot.
import { load } from 'cheerio'

const clean = text => text.replace(/\s+/g, ' ').trim()

export function profiles(html) {
  const $ = load(html)
  const entries = []
  $('.pxl-grid-item').each((_, item) => {
    const name = clean($(item).find('.pxl-item--title').text())
    const target = $(item).find('[data-target]').attr('data-target')
    if (!name || !/^\.pxl-page-popup-template-\d+$/.test(target)) {
      throw new Error('Missing profile link for ' + name)
    }
    const popup = $(target)
    const headings = '[data-widget_type="pxl_heading.default"]'
    if (popup.length !== 1 || clean(popup.find(headings).first().text()) !== name) {
      throw new Error('Mismatched profile for ' + name)
    }
    // Elementor leaves hidden sample contacts and unused biographies in the DOM.
    popup.find('script,style,[hidden],.elementor-hidden-desktop.elementor-hidden-mobile').remove()
    const blocks = []
    let started = false
    popup.find(headings + ',[data-widget_type="pxl_text_editor.default"]').each((_, el) => {
      const widget = $(el)
      if (widget.is(headings)) {
        const title = clean(widget.text())
        if (/^(biography|bio|profile)$/i.test(title)) started = true
        else if (started && title) blocks.push(title)
      } else if (started) {
        // Ignore layout-only line breaks while keeping separate paragraphs.
        widget.find('br').replaceWith(' ')
        const paragraphs = widget.find('p,li')
        const nodes = paragraphs.length ? paragraphs : widget
        nodes.each((_, p) => {
          const text = clean($(p).text())
          if (text) blocks.push(text)
        })
      }
    })
    if (!blocks.length) throw new Error('Missing biography for ' + name)
    entries.push([name, blocks.join('\n\n')])
  })
  if (!entries.length) throw new Error('No profiles found')
  return Object.fromEntries(entries)
}
