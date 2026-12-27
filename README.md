# WordPress snapshot site

Generate a static site from a WordPress sitemap index. The generator builds
HTML, a searchable text index and a directory. It walks internal links and
archive pages, collects local assets and checks linked PDFs before release.
There is optional support for PXL navigation, gallery and profile widgets,
Elementor dependencies and Slider Revolution assets.

## Run locally

Use Node.js 24 and a WordPress site you have permission to publish. The source
needs a Yoast-style `/sitemap_index.xml` listing page and post sitemaps.
Change the example URLs to your source and static destination.

```sh
npm ci --ignore-scripts
npm test
export SITE_SETTINGS='{"source":"https://cms.example.org","target":"https://site.example.org"}'
npm run build
```

The build writes `output/manifest.json` and content-addressed `.out` files.
Read the manifest to resolve each path to its SHA-256 object. Text content
uses gzip. The manifest includes content types, byte lengths and compression
flags. Serve the site with an `X-Robots-Tag: noindex` header. Generated HTML
also includes a robots meta tag.

## Settings

Use a JSON object in `SITE_SETTINGS`. Both origins must be HTTPS. Keep the
deployment configuration outside version control.

- Use `groups` for required sitemap types and labels. Turn on `fetchTitles`
  to read paginated WordPress search results. Use `words` for slug labels.
- Use `aliases` for path mappings and `extras` for additional entry pages.
  Set `home`, `directory` and `index` to change internal destinations.
- Add paths for `team` and `articles` to populate optional directory sections.
  Enable `partners` for a homepage logo gallery. These options expect the
  widget markup handled by directory.mjs and profiles.mjs.
- Set `checks` to an array of page descriptors. Each needs a `path` and can
  include required `words`. The full list of fields is in settings.mjs.
- The builder reads scripts as static content. It never executes scripts from
  the source site. Only use trusted content suitable for the published site.

## Publication

The release workflow installs locked dependencies, runs offline tests and
publishes the generated site from the main branch. Set repository secrets
`SITE_SETTINGS`, `PUBLISH_ORIGIN` and `PUBLISH_TOKEN` for your deployment.
The token must authorize only the site's publication endpoint.

The endpoint accepts authenticated GET and PUT requests at
`/_publish/manifest`. Read the previous revision with GET. For new objects,
PUT raw bytes to `/_publish/{sha256}`. The store must check the digest and
return 204 for a successful write. Commit the manifest only when its
`parent` equals the previous `updatedAt`, with an atomic compare-and-swap.
The publisher reads back the new revision and checks the deployed pages.

Hourly checks compare source metadata to the current release. Changed content
triggers a rebuild. Unchanged assets can be reused between daily refreshes.
Use the manual force option to refresh every asset immediately. An incomplete
build leaves the previous manifest in place.
