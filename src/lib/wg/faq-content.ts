// The Work Hub landing-page FAQ. Single source of truth: rendered by the
// member-facing accordion (landing.tsx) AND emitted as FAQPage JSON-LD on
// the /work-guideline document (server-rendered, accurate, verbatim).

export const WORK_HUB_FAQS: { q: string; a: string }[] = [
  {
    q: "Is Muxamil affiliated with Microsoft or Google?",
    a: "No. Muxamil Work Hub is operated by Muxamil.co. We are not affiliated with, endorsed by, or sponsored by Microsoft or Google. We help you verify and liquidate gift cards you legitimately earned through their public rewards programs.",
  },
  {
    q: "How long does verification take?",
    a: "Your 24-hour verification countdown starts once both your card and your payment details are saved, and it shows as a live countdown on your submission page. It is a target window — approvals and payments are always confirmed manually by our team and never issued automatically.",
  },
  {
    q: "What information do I need to submit?",
    a: "A screenshot of your redeemed card, the card code when the program requires it, and your payment details in Step 2 (Easypaisa, JazzCash or UPaisa mobile number). We never ask for your Microsoft or Google password, OTP codes, recovery codes, wallet PINs, or account access.",
  },
  {
    q: "How do I receive my payment?",
    a: "Choose your Easypaisa, JazzCash or UPaisa wallet when you submit. Once verification is approved, our team sends your payment and records it with a transaction reference and proof. You will see the method, reference, and completion date in your Payment History page.",
  },
  {
    q: "Why was my submission rejected?",
    a: "Common reasons include unclear screenshots, codes already redeemed elsewhere, or mismatched card values. Every rejection includes a written reason so you know exactly what to fix before resubmitting.",
  },
];
