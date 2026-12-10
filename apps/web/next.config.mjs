export default {
  poweredByHeader: false,
  async rewrites() {
    const configuredApi = process.env.INTERNAL_API_URL?.trim().replace(/\/+$/, '');
    const api = configuredApi || (process.env.VERCEL === '1' ? undefined : 'http://127.0.0.1:4000');
    return {
      beforeFiles: api ? [{ source: '/api/:path*', destination: api + '/api/:path*' }] : [],
    };
  },
};
