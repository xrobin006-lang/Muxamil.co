import type { Metadata } from "next";
import WorkGuidelinePage from "@/components/work-guideline-page";
import { WORK_HUB_FAQS } from "@/lib/wg/faq-content";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "https://muxamil.co";

export const metadata: Metadata = {
  title: "Work Hub — Rewards Programs, Tutorials & Payouts",
  description:
    "Explore work programs, tutorials, submissions, card rates and payout tracking inside Muxamil.co.",
  keywords: [
    "Muxamil Work Hub",
    "rewards programs",
    "tutorials",
    "card rates",
    "payout tracking",
    "gift card verification",
  ],
  alternates: { canonical: "/work-guideline" },
  openGraph: {
    title: "Muxamil Work Hub — Rewards Programs, Tutorials & Payouts",
    description:
      "Explore work programs, tutorials, submissions, card rates and payout tracking inside Muxamil.co.",
    siteName: "Muxamil.co",
    type: "website",
    url: "/work-guideline",
    images: [{ url: "/wg-og.jpg", width: 1200, height: 630, alt: "Muxamil Work Hub" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Muxamil Work Hub — Rewards Programs, Tutorials & Payouts",
    description:
      "Explore work programs, tutorials, submissions, card rates and payout tracking inside Muxamil.co.",
    images: ["/wg-og.jpg"],
  },
  robots: { index: true, follow: true },
};

/** Accurate, verbatim FAQPage structured data — the same Q&As the landing
 *  page renders (single source of truth: lib/wg/faq-content.ts). */
function FaqJsonLd() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: WORK_HUB_FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
  return (
    <script
      type="application/ld+json"
      // JSON.stringify output is escaped for a script context by React.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
    />
  );
}

/** BreadcrumbList — the Work Hub is one level below the site root. */
function BreadcrumbJsonLd() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Muxamil.co", item: `${siteUrl}/` },
      { "@type": "ListItem", position: 2, name: "Work Hub", item: `${siteUrl}/work-guideline` },
    ],
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
    />
  );
}

export default function Page() {
  return (
    <>
      <FaqJsonLd />
      <BreadcrumbJsonLd />
      <WorkGuidelinePage />
    </>
  );
}
