/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets the dev server accept requests through a tunnel (Agora calls our tool routes).
  allowedDevOrigins: ['*.trycloudflare.com', '*.ngrok-free.app', '*.ngrok.app'],
};
export default nextConfig;
