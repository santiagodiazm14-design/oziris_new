import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
        port: "4000",
        pathname: "/uploads/**",
      },
      {
        protocol: "http",
        hostname: "localhost",
        port: "4000",
        pathname: "/media/**",
      },
      {
        protocol: "https",
        hostname: "oziris-new.onrender.com",
        pathname: "/media/**",
      },
      {
        protocol: "https",
        hostname: "oziris-new.onrender.com",
        pathname: "/uploads/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "**.soundhelix.com",
      },
    ],
  },
};

export default nextConfig;
