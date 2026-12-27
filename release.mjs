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
} catch {
  console.error('Site task failed during '+(generator?.phase||stage))
  process.exitCode=1
}
