// Avoid printing source URLs, content, credentials or release inventories.
let stage='validate configuration', generator
try {
  const local=process.argv.includes('--build')
  if (local && process.env.PUBLISH_TOKEN) throw Error('Local builds require unset credentials')
  if (!local && (!process.env.PUBLISH_TOKEN || !process.env.PUBLISH_ORIGIN)) throw Error('Publication credentials required')
  generator=await import('./build.mjs')
  console.log('Building static site')
  const manifest=await generator.build({
    fullCheck:process.env.FULL_CHECK==='true', rebuild:process.env.REBUILD==='true'
  })
  if (!local) {
    stage='verify published site'
    generator=undefined
    const {verify}=await import('./check.mjs')
    await verify(manifest)
    console.log('Published revision and live pages verified')
  } else console.log('Local site generated')
} catch (error) {
  // Only fixed labels and numeric response codes may appear in CI output.
  const label = /^(Source|Publication) HTTP [1-5][0-9]{2}$/.test(error.message) ? error.message :
    error.message==='Network request failed' ? 'connection failure' :
    error?.message?.startsWith('Missing or invalid ') ? 'invalid source structure' :
    error instanceof SyntaxError ? 'invalid JSON' :
    error instanceof TypeError ? 'invalid response type' : 'validation failed'
  console.error('Site task failed during '+(generator?.phase||stage)+' ('+label+')')
  process.exitCode=1
}
