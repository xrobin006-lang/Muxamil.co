import CommHubApp from "@/components/app/commhub-app";
import { getLayoutBranding } from "@/lib/site-branding";

/**
 * Homepage. CommHubApp is a client-side application shell; server-side it
 * renders the boot splash, so the two blocks below exist for crawlers and
 * non-JavaScript visitors:
 *  1. JSON-LD (Organization + WebSite) — accurate platform identity.
 *  2. <noscript> — the real headline copy + in-site links (no JavaScript
 *     required), so link unfurlers and non-rendering crawlers see genuine
 *     content instead of only a loading indicator.
 */
export default async function Home() {
  const { siteName, siteDescription, branding } = await getLayoutBranding();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "https://muxamil.co";
  const description = branding.metaDescription?.trim() || siteDescription || undefined;
  const logoUrl = branding.ogImageAsset?.url || undefined;

  const orgJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: siteName,
    url: `${siteUrl}/`,
    ...(logoUrl ? { logo: logoUrl } : {}),
    ...(description ? { description } : {}),
  };
  const siteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: siteName,
    url: `${siteUrl}/`,
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd).replace(/</g, "\\u003c") }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd).replace(/</g, "\\u003c") }}
      />
      <CommHubApp />
      <noscript>
        <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "0 auto", padding: "48px 24px", textAlign: "center" }}>
          <h1>{siteName} — One Home for Your Entire Community</h1>
          <p style={{ color: "#4b5563" }}>
            {description ||
              "Stay connected, stay informed, and communicate directly with your community from one secure platform. Official announcements, private admin chat, and communities run by verified creators."}
          </p>
          <p>
            Muxamil.co is a web application — please enable JavaScript to sign in and use the
            community. The{" "}
            <a href="/work-guideline">Muxamil Work Hub</a> page also lists current rewards programs
            and tutorials.
          </p>
        </div>
      </noscript>
    </>
  );
}
