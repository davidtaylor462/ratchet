const API = process.env.RATCHET_API ?? 'http://127.0.0.1:4310';

/** @type {import('next').NextConfig} */
export default {
  // Proxy only for this machine's own names, so a rebound DNS name cannot read traces through here.
  async rewrites() {
    return ['localhost', '127.0.0.1'].map((host) => ({
      source: '/api/:path*',
      has: [{ type: 'host', value: host }],
      destination: `${API}/api/:path*`,
    }));
  },
};
