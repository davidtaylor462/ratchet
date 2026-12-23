const API = process.env.RATCHET_API ?? 'http://127.0.0.1:4310';

/** @type {import('next').NextConfig} */
export default {
  // Model calls take minutes; the default 30s would report failure while the API carries on and spends.
  experimental: { proxyTimeout: 15 * 60_000 },
  // Proxy only for this machine's own names, so a rebound DNS name cannot read traces through here.
  async rewrites() {
    return ['localhost', '127.0.0.1'].map((host) => ({
      source: '/api/:path*',
      // The value is a regular expression, so the dots are escaped.
      has: [{ type: 'host', value: host.replaceAll('.', '\\.') }],
      destination: `${API}/api/:path*`,
    }));
  },
};
