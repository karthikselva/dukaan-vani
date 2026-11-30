/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server in .next/standalone, used by the Dockerfile.
  output: 'standalone',
  // Lets the dev server accept requests through a tunnel (Agora calls our tool routes).
  allowedDevOrigins: ['*.trycloudflare.com', '*.ngrok-free.app', '*.ngrok.app'],
};
export default nextConfig;
