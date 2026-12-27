import { config } from './settings.mjs'
// Dependencies assembled at runtime, absent from the HTML link/script inventory.
const elementor = '/wp-content/plugins/elementor/assets/'
const slider = '/wp-content/plugins/revslider/public/'

export function dynamicAssets(path, text) {
  const files = new Set()
  if (path.startsWith(elementor + 'js/')) {
    for (const [, name] of text.matchAll(/__elementorLoadChunk\(\s*[`'"]([\w-]+)[`'"]/g)) {
      files.add(elementor + 'js/chunks/' + name + '.min.js')
    }
    // Elementor uses the asset root and a debug-dependent minification suffix.
    for (const [, name, ext] of text.matchAll(/\$\{\w+\}((?:lib|css)\/[\w/-]+)\$\{\w+\}\.(js|css)\b/g)) {
      files.add(elementor + name + '.min.' + ext)
    }
    if (text.includes('/elementor/css/custom-lightbox.min.css')) {
      files.add('/wp-content/uploads/elementor/css/custom-lightbox.min.css')
    }
  }
  if (path === slider + 'js/sr7.js') {
    // SR7 bundles most modules. Only these have standalone production files.
    for (const module of ['page', 'defaults', 'migration', 'libs/webgl']) {
      files.add(slider + 'js/' + module + '.js')
    }
    for (const style of ['sr7', 'sr7.lp', 'sr7.btns', 'sr7.filters', 'sr7.nav', 'sr7.media']) {
      files.add(slider + 'css/' + style + '.css')
    }
    for (const [, font] of text.matchAll(/public\/(css\/fonts\/[\w/-]+\.css)\b/g)) {
      files.add(slider + font)
    }
  }
  return [...files]
}

// Optional literal asset policies for missing decorative files in third-party stylesheets.
export function fixTheme(path, text) {
  const rule=Object.hasOwn(config.css,path) && config.css[path]
  if (!rule) return text
  return text
    .replace(/,\s*url\(['"]?([^'")]+)['"]?\)\s*format\(['"]woff['"]\)/g,
      (all, name) => rule.removeWoff.includes(name) ? '' : all)
    .replace(/url\(['"]?([^'")]+)['"]?\)/g,(all,name)=>{
      if (rule.removeImages.includes(name)) return 'none'
      if (!Object.hasOwn(rule.fallbacks,name)) return all
      const [url,width]=rule.fallbacks[name]
      return 'url("'+url+'") center / '+width+'px auto no-repeat'
    })
}
