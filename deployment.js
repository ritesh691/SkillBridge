// Deployment configuration is deliberately separate from .env setup and the demo.
function configuration(env, uri, demo = false) {
  const production = env.NODE_ENV === 'production'
  if (env.RENDER === 'true' && !production) throw Error('Render requires NODE_ENV=production.')
  if (env.PUBLIC_LISTINGS_ONLY && !['true', 'false'].includes(env.PUBLIC_LISTINGS_ONLY))
    throw Error('Set PUBLIC_LISTINGS_ONLY to true or false.')
  const publicOnly = env.PUBLIC_LISTINGS_ONLY === 'true'
  if (demo && (production || publicOnly)) throw Error('The demo is restricted to local development.')
  if ((production || publicOnly) && env.AUTO_SYNC !== 'true')
    throw Error('Public services require AUTO_SYNC=true.')
  const profile = env.SYNC_PROFILE || (publicOnly ? 'pilot' : 'full')
  if (!['pilot', 'full'].includes(profile)) throw Error('Use the pilot or full sync profile.')
  const host = env.HOST || (production ? '0.0.0.0' : '127.0.0.1')
  const port = Number(env.PORT || 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT.')
  if (env.RENDER === 'true' && host !== '0.0.0.0') throw Error('Set HOST=0.0.0.0 on Render.')
  const options = { production, publicOnly, profile, host, port, proxy: env.TRUST_PROXY === '1' }
  if (production && !options.proxy) throw Error('Use one trusted TLS proxy and set TRUST_PROXY=1.')
  if (publicOnly) return options
  if (!env.SESSION_SECRET || env.SESSION_SECRET.trim().length < 32)
    throw Error('Set a private SESSION_SECRET of at least 32 characters.')
  if (!production) return options

  const origin = env.PUBLIC_ORIGIN || env.RENDER_EXTERNAL_URL
  if (!origin || !URL.canParse(origin) || new URL(origin).origin !== origin || !origin.startsWith('https://'))
    throw Error('Set PUBLIC_ORIGIN to the exact HTTPS origin without a trailing slash.')
  if (
    /change.?me|example|placeholder|local.?only|demo.?secret/i.test(env.SESSION_SECRET) ||
    new Set(env.SESSION_SECRET).size < 12
  )
    throw Error('Use a unique high-entropy SESSION_SECRET.')
  // This deployment targets an authenticated TLS Atlas database. Never echo the URI.
  let db
  try {
    db = new URL(uri)
  } catch {
    throw Error('A production Atlas database URI is required.')
  }
  const unsafeTLS = [...db.searchParams].some(
    ([key, value]) =>
      (/^(tls|ssl)$/i.test(key) && value.toLowerCase() !== 'true') ||
      /^(tlsInsecure|tlsAllowInvalidCertificates|tlsAllowInvalidHostnames)$/i.test(key),
  )
  if (
    db.protocol !== 'mongodb+srv:' ||
    !db.hostname.endsWith('.mongodb.net') ||
    !db.username ||
    !db.password ||
    unsafeTLS ||
    !/^\/[a-zA-Z0-9_-]+$/.test(db.pathname) ||
    /(^|[_-])(demo|test|check)([_-]|$)/i.test(db.pathname.slice(1)) ||
    /^\/(admin|local|config)$/i.test(db.pathname)
  )
    throw Error('Use an authenticated TLS Atlas URI and a dedicated production database.')
  return { ...options, origin }
}

function productionTransport(options) {
  return (req, res, next) => {
    if (!req.secure) return res.status(403).json({ error: 'HTTPS required.' })
    if (options.origin && !['HEAD', 'GET'].includes(req.method) && req.get('origin') !== options.origin)
      return res.status(403).json({ error: 'Use the application origin.' })
    return next()
  }
}
module.exports = { configuration, productionTransport }
