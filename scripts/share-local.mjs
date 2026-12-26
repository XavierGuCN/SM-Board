import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'

// Local-only siteverify double. Neither this service nor the test widget is
// included in the production Worker or the application HTML.
async function verify(request) {
  if (
    request.url !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify' ||
    request.method !== 'POST'
  )
    return new Response(null, { status: 403 })
  const params = new URLSearchParams(await request.text())
  const proof = params.get('response')
  return Response.json({
    success:
      params.get('secret') === 'simulation' &&
      ['local-token', 'old', 'bad-host', 'bad-action'].includes(proof),
    hostname: proof === 'bad-host' ? 'example.org' : '127.0.0.1',
    action: proof === 'bad-action' ? 'wrong' : 'create_share',
    challenge_ts: new Date(Date.now() - (proof === 'old' ? 310000 : 0)).toISOString(),
  })
}
const widget = `<script>if (location.pathname === '/') window.turnstile={
  render(el,options) {
    if (options.action !== 'create_share' || options.sitekey !== 'simulation') throw Error('Invalid test widget')
    queueMicrotask(()=>options.callback('local-token'))
    return 1
  },remove() {}
}</script>`
export async function localWorker(bindings = {}, port = 0, outboundService = verify) {
  const html = (await readFile('dist/index.html', 'utf8')).replace('</head>', widget + '</head>')
  return new Miniflare(
    convertV4MiniflareOptions({
      scriptPath: '.edge/worker.js',
      modules: true,
      compatibilityDate: '2026-12-17',
      host: '127.0.0.1',
      port,
      cf: false,
      kvNamespaces: ['RELEASES'],
      durableObjects: { LOCAL_REGISTRATION: { className: 'ShareCoordinator', useSQLite: true } },
      r2Buckets: bindings.PRIVATE_ENABLED === 'true' ? ['SHARE_BUCKET', 'PRIVATE_BUCKET'] : ['SHARE_BUCKET'],
      bindings: {
        SHARE_HOSTNAME: '127.0.0.1',
        SHARING_ENABLED: 'true',
        TURNSTILE_SITE_KEY: 'simulation',
        TURNSTILE_SECRET_KEY: 'simulation',
        ...bindings,
      },
      serviceBindings: {
        ASSETS: async (req) =>
          new Response(req.method === 'HEAD' ? null : html, {
            headers: { 'content-type': 'text/html;charset=utf-8' },
          }),
      },
      outboundService,
    }),
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await localWorker({}, Number(process.env.PORT || 8787))
  console.log('Local SM Board with simulated Turnstile and temporary storage at', String(await server.ready))
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.dispose())
}
