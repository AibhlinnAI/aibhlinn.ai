# ask-worker, the Ask us form's Worker

`ask.html` on aibhlinn.ai posts a plain HTML form to
`https://ask.aibhlinn.ai/send`. This Cloudflare Worker:

1. drops anything that fills the hidden honeypot box (`website`), and
   still sends the browser to the thank-you page,
2. holds back more than three sends a minute from one connection, using
   Cloudflare's rate limiting binding keyed on a hash of the IP address,
3. checks the answers against `TOPICS` in `src/enquiry.js`,
4. emails them to our routed inbox through Cloudflare Email Routing, with
   the topic in the subject and Reply-To set to the person who asked,
5. redirects to `https://aibhlinn.ai/thanks.html`, or to
   `https://aibhlinn.ai/ask-again.html` when a send is held, incomplete
   or fails.

It stores nothing and logs nothing. No database, no KV, observability off.
It needs no packages at run time: the email is built by hand in
`src/enquiry.js`.

## Why a subdomain

aibhlinn.ai is served by GitHub Pages with Cloudflare DNS only (grey
cloud), so a Worker route on aibhlinn.ai itself would never see a request.
`ask.aibhlinn.ai` is a Workers custom domain: deploying creates its DNS
record and certificate, and nothing about the main site changes.

## How email is sent

The `send_email` binding sends from `ask@aibhlinn.ai` (the routing domain)
to a **verified Email Routing destination address**. That is the address
our routed mail already goes to. It is set as the `ENQUIRY_TO` secret so
the address is never in this public repository. Cloudflare allows a
routing-only domain to send to verified destination addresses; if a send
ever fails with `E_SENDER_DOMAIN_NOT_AVAILABLE`, onboard aibhlinn.ai to
Cloudflare Email Sending (Dashboard, Email Service, Email Sending) and try
again.

## Test locally

Local runs simulate sending: no real email leaves the machine.

```bash
cd ask-worker
npm install
cp .dev.vars.example .dev.vars
npm test            # the form rules, plain Node
npm run test:local  # starts wrangler dev and posts the form for real
```

`test:local` checks that a good post produces one email and goes to the
thank-you page, the honeypot sends nothing, a missing answer goes to
ask-again, and a fourth post in a minute is held by the rate limit. It
prints the simulated email.

## Deploy (the owner's step)

```bash
cd ask-worker
npm install
npm run login       # sign wrangler in to Cloudflare
npm run deploy      # creates ask.aibhlinn.ai and its certificate
npm run set-inbox   # type the verified destination address
npm run tail        # optional: watch for a send error code while testing
```

Deploy the Worker and set the secret before the site change that links to
`ask.html` goes live, or the form has nowhere to post.
