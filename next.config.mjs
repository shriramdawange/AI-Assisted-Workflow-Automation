/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['pg'],
  poweredByHeader: false,
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
