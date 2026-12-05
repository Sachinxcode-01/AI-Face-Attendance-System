import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (
    process.env.NEXT_PUBLIC_PORTAL_URL ||
    "https://ai-face-attendance-system-portal.vercel.app"
  ).replace(/\/+$/, "");

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/auth/login", "/auth/register", "/privacy", "/terms"],
        disallow: [
          "/api/",
          "/student",
          "/teacher",
          "/admin",
          "/parent",
          "/auth/oauth/",
          "/auth/mfa",
          "/auth/reset-password",
          "/auth/verify",
          "/auth/accept-invitation",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
