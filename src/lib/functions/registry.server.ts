// Registry of backend functions ported from the source project. Each loads on first use.
type Mod = { handler: (req: Request) => Response | Promise<Response> };

const registry: Record<string, () => Promise<Mod>> = {
  "admin-register": () => import("./admin-register.server"),
  "ai-health": () => import("./ai-health.server"),
  "bunny-cdn": () => import("./bunny-cdn.server"),
  "chatbot": () => import("./chatbot.server"),
  "content-redirect": () => import("./content-redirect.server"),
  "crawl4ai-bridge": () => import("./crawl4ai-bridge.server"),
  "create-razorpay-order": () => import("./create-razorpay-order.server"),
  "create-subscription-order": () => import("./create-subscription-order.server"),
  "create-zoom-meeting": () => import("./create-zoom-meeting.server"),
  "deep-search-lecture": () => import("./deep-search-lecture.server"),
  "dependency-scan": () => import("./dependency-scan.server"),
  "fetch-youtube-transcript": () => import("./fetch-youtube-transcript.server"),
  "firecrawl-scrape": () => import("./firecrawl-scrape.server"),
  "generate-embedding": () => import("./generate-embedding.server"),
  "get-lesson-url": () => import("./get-lesson-url.server"),
  "get-video-stream": () => import("./get-video-stream.server"),
  "get-zoom-signature": () => import("./get-zoom-signature.server"),
  "import-banner-image": () => import("./import-banner-image.server"),
  "initiate-refund": () => import("./initiate-refund.server"),
  "log-security-event": () => import("./log-security-event.server"),
  "manage-session": () => import("./manage-session.server"),
  "notify-ai": () => import("./notify-ai.server"),
  "notion-page": () => import("./notion-page.server"),
  "payments-health": () => import("./payments-health.server"),
  "pdf-proxy": () => import("./pdf-proxy.server"),
  "platform-stats": () => import("./platform-stats.server"),
  "razorpay-refund-webhook": () => import("./razorpay-refund-webhook.server"),
  "razorpay-webhook": () => import("./razorpay-webhook.server"),
  "recover-enrollment": () => import("./recover-enrollment.server"),
  "request-account-deletion": () => import("./request-account-deletion.server"),
  "resolve-doubt": () => import("./resolve-doubt.server"),
  "resolve-storage-pdf": () => import("./resolve-storage-pdf.server"),
  "score-quiz": () => import("./score-quiz.server"),
  "security-regression": () => import("./security-regression.server"),
  "seed-knowledge": () => import("./seed-knowledge.server"),
  "self-enroll-free": () => import("./self-enroll-free.server"),
  "send-phone-otp": () => import("./send-phone-otp.server"),
  "sentry-report": () => import("./sentry-report.server"),
  "settle-pending-payments": () => import("./settle-pending-payments.server"),
  "setup-admin": () => import("./setup-admin.server"),
  "start-subscription-trial": () => import("./start-subscription-trial.server"),
  "summarize-video": () => import("./summarize-video.server"),
  "validate-email": () => import("./validate-email.server"),
  "verify-phone-otp": () => import("./verify-phone-otp.server"),
  "verify-razorpay-payment": () => import("./verify-razorpay-payment.server"),
  "verify-subscription-payment": () => import("./verify-subscription-payment.server"),
};

/** Functions called by outside services (payment provider webhooks, scheduler). */
export const PUBLIC_FUNCTIONS = new Set(["razorpay-webhook", "razorpay-refund-webhook", "settle-pending-payments", "pdf-proxy"]);

export async function runFunction(name: string, request: Request): Promise<Response> {
  const load = registry[name];
  if (!load) return Response.json({ error: "Function not found" }, { status: 404 });
  try {
    const mod = await load();
    return await mod.handler(request);
  } catch (err) {
    console.error(`[functions/${name}]`, err);
    return Response.json({ error: "Internal error" }, { status: 500 });
  }
}
