// The Ask us Worker, served at https://ask.aibhlinn.ai.
//
// ask.html posts a plain HTML form to /send. This Worker checks the
// answers, emails them to our routed inbox, and sends the browser on to
// the thank-you page. It stores nothing and logs nothing: no database,
// no KV, no logs of what anyone typed.
//
// Junk is slowed two ways, with no outside service:
//   1. a honeypot field people never see (robots fill it in), and
//   2. Cloudflare's rate limiting binding, keyed on a hash of the IP
//      address, so a burst of sends from one connection is turned away.

import { EmailMessage } from "cloudflare:email";
import {
  AGAIN_URL, FORM_URL, FROM_ADDRESS, MAX_BODY_BYTES, THANKS_URL,
  buildMime, isHoneypot, readEnquiry,
} from "./enquiry.js";

const go = (url) => new Response(null, { status: 303, headers: { Location: url, "Cache-Control": "no-store" } });

async function keyFor(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`ask:${ip}`));
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Anything but a form post goes to the form itself.
    if (request.method !== "POST" || url.pathname !== "/send") return go(FORM_URL);

    const type = request.headers.get("Content-Type") || "";
    if (!/^application\/x-www-form-urlencoded\b/i.test(type)) return go(AGAIN_URL);
    const declared = Number(request.headers.get("Content-Length") || 0);
    if (declared > MAX_BODY_BYTES) return go(AGAIN_URL);

    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return go(AGAIN_URL);
    const form = new URLSearchParams(raw);

    // A robot that fills the hidden field is thanked and sends nothing.
    if (isHoneypot(form)) return go(THANKS_URL);

    const { success } = await env.ASK_LIMIT.limit({ key: await keyFor(request) });
    if (!success) return go(AGAIN_URL);

    const result = readEnquiry(form);
    if (!result.ok) return go(AGAIN_URL);

    try {
      const to = env.ENQUIRY_TO;
      if (!to) throw new Error("ENQUIRY_TO is not set");
      const mime = buildMime({ to, enquiry: result.enquiry });
      await env.EMAIL.send(new EmailMessage(FROM_ADDRESS, to, mime));
    } catch (err) {
      // The error code only, never the message contents.
      console.error("send failed", err && (err.code || err.name));
      return go(AGAIN_URL);
    }
    return go(THANKS_URL);
  },
};
