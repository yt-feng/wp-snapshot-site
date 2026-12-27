import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'

const source='https://cms.example.org',target='https://site.example.org'
const publisher='https://storage.example.org'
const data={source,target,aliases:{'/old/':'/docs/'},home:'/welcome',fetchTitles:true,
  header:{id:'banner',icon:'/icon.png',lang:'en',titles:['Site','Info','Docs'],badgeClass:'badge',links:{'/help':'Help'}}}
process.env.SITE_SETTINGS=JSON.stringify(data)
process.env.PUBLISH_ORIGIN=publisher
process.env.PUBLISH_TOKEN='synthetic-test'
const {validate}=await import('../settings.mjs')
const {renderPage}=await import('../page.mjs')
const {build}=await import('../build.mjs')
const {localize}=await import('../files.mjs')
const {profiles}=await import('../profiles.mjs')
const {collect}=await import('../io.mjs')
const {verify}=await import('../check.mjs')
const wrap=body=>'<html><head><title>Page</title></head><body>'+body+'</body></html>'
const image='/wp-content/uploads/photo.png'

test('rejects unknown settings, cross-origin paths and executable markup',()=>{
  for (const args of [{command:'run'},{source:'http://example.org'},{target:source},{home:'//example.org/'},
    {aliases:{'/a/':'/../b/'}},{words:{a:'<script>'}},{scripts:['https://example.org/a.js']}])
    assert.throws(()=>validate({...data,...args}))
})

test('localizes embedded URLs without following external assets or executing scripts',()=>{
  const page=renderPage(wrap('<h1>Document</h1><script src="https://external.example.net/1.js"></script>'+
    '<a href="'+source+'/old/">Learn</a><a href="'+source+'/">Home</a><img src="'+source+image+'">'+
    '<object data="/wp-content/uploads/guide.pdf"></object><div class="pxl-grid-pagination"><a href="#3">3</a></div>'),'/archive/')
  assert.ok(page.body.includes('Download PDF'))
  assert.ok(page.body.includes('href="/welcome"'))
  assert.ok(page.links.has('/archive/page/2/'))
  assert.ok(page.links.has('/docs/'))
  assert.ok(page.assets.has(image))
  assert.ok(!page.body.includes('external.example.net'))
  assert.ok(!page.searchable.includes('help'))
  assert.equal(localize(source.replaceAll('/','\\/')+'\\/post'),target.replaceAll('/','\\/')+'\\/post')
  assert.equal(collect('https://elsewhere.test'+image).size,0)
  assert.throws(()=>renderPage('<title>Title</title>', '/broken/'))
})

test('only visible biography content is included',()=>{
  const heading=t=>'<div data-widget_type="pxl_heading.default">'+t+'</div>'
  const html='<div class="pxl-grid-item"><h3 class="pxl-item--title">Example</h3><div data-target=".pxl-page-popup-template-1"></div></div>'+
    '<div class="pxl-page-popup-template-1">'+heading('Example')+heading('Profile')+
    '<div data-widget_type="pxl_text_editor.default"><p>Author</p><p hidden>Draft</p></div></div>'
  assert.deepEqual(profiles(html),{Example:'Author'})
  assert.throws(()=>profiles(html.replace('Example','Missing')))
})

test('publishes only complete content and verifies the selected revision',async t=>{
  let manifest={},bad=false,commits=0
  const files=new Map()
  const inputs={
    '/sitemap_index.xml':'<sitemapindex><sitemap><loc>'+source+'/page-sitemap.xml</loc></sitemap><sitemap><loc>'+source+'/post-sitemap.xml</loc></sitemap></sitemapindex>',
    '/page-sitemap.xml':'<urlset><url><loc>'+source+'/</loc></url></urlset>',
    '/post-sitemap.xml':'<urlset><url><loc>'+source+'/docs/</loc></url></urlset>',
    '/':wrap('<a href="/docs/">Docs</a>'),
    '/docs/':wrap('<h1>Guide</h1><img src="'+image+'">'),
    [image]: 'fixture'
  }
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const {origin,pathname}=new URL(url)
    assert.equal(options.redirect,'manual')
    if(origin===publisher) {
      assert.equal(options.headers.authorization,'Bearer synthetic-test')
      const key=pathname.split('/').pop()
      if(options.method==='GET') return Response.json(manifest)
      if(key==='manifest') {
        const next=JSON.parse(options.body)
        assert.equal(next.parent,manifest.updatedAt??null)
        assert.ok(Object.values(next.files).every(f=>files.has(f.hash)))
        manifest=next
        commits++
      } else {
        assert.equal(key,createHash('sha256').update(options.body).digest('hex'))
        files.set(key,options.body)
      }
      return new Response(null,{status:204})
    }
    assert.equal(options.headers?.authorization,undefined)
    if(origin===target) return new Response(inputs['/'],{headers:{'x-robots-tag':'noindex'}})
    assert.equal(origin,source)
    if(pathname==='/wp-json/wp/v2/search') return Response.json(
      [{title:'Docs',url:source+'/docs/',subtype:'post'}],{headers:{'x-wp-totalpages':'1'}})
    if(pathname===image && bad) return new Response('missing',{status:404})
    assert.ok(pathname in inputs)
    return new Response(inputs[pathname])
  })
  await build()
  const count=files.size
  assert.equal(manifest.files['/old/'].hash,manifest.files['/docs/'].hash)
  assert.match(gunzipSync(files.get(manifest.files['/search.json'].hash)).toString(),/guide/)
  await verify(manifest)
  await build()
  assert.equal(files.size,count)
  assert.equal(commits,2)
  bad=true
  await assert.rejects(build({fullCheck:true}),/incomplete content/)
  assert.equal(commits,2)
})
