// The Ask us form's rules, kept apart from the Worker so they can be
// tested with plain Node. Nothing here sends, stores or logs anything.

export const SITE = "https://aibhlinn.ai";
export const THANKS_URL = `${SITE}/thanks.html`;
export const AGAIN_URL = `${SITE}/ask-again.html`;
export const FORM_URL = `${SITE}/ask.html`;

// The sender is on the aibhlinn.ai routing domain. Replies go to the
// person who filled in the form, through Reply-To.
export const FROM_ADDRESS = "ask@aibhlinn.ai";
export const FROM_NAME = "AibhlínnAI Ask us form";

export const MAX_BODY_BYTES = 32 * 1024;
const MAX_FIELD = 4000;
const MAX_SHORT = 300;

// Every topic on ask.html, in the order the page shows them. Each field
// is [name, label in the email, required?, short?]. Field names match
// the name attributes in ask.html; change the two together.
export const TOPICS = {
  events: {
    label: "Neuro-affirming event support",
    fields: [
      ["organisation", "Organisation", false, true],
      ["event", "Event name and dates", true, true],
      ["people", "Roughly how many people are coming", true, true],
      ["help", "What they would like help with", false, true],
      ["more", "Anything else", false, false],
    ],
  },
  ai: {
    label: "AI and automation",
    fields: [
      ["organisation", "Organisation", false, true],
      ["tasks", "Tasks they have in mind", true, false],
      ["often", "How often these tasks are done", false, true],
      ["roles", "Roles that do these tasks now", false, true],
      ["tools", "Tools currently used", false, true],
      ["sensitive", "Personal or sensitive information involved", true, true],
      ["more", "Anything else", false, false],
    ],
  },
  advocacy: {
    label: "Neurodivergence advocacy",
    fields: [
      ["organisation", "Organisation", false, true],
      ["message", "What they would like to talk about", true, false],
    ],
  },
  hello: {
    label: "Just hello",
    fields: [["message", "Message", true, false]],
  },
  app: {
    label: "Help with an app",
    fields: [
      ["device", "Where they use the app", false, true],
      ["message", "What happened, and what would put things right", true, false],
    ],
  },
};

// Answers that are picked from a list must be one of the list's values.
const CHOICES = {
  help: [
    "Program online on the big screens and on phones",
    "Planned breaks",
    "Quiet space times",
    "A plain language program",
  ],
  sensitive: ["Yes", "No", "Not sure"],
  device: ["Android app from Google Play", "In a web browser", "Both"],
};

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

// Line breaks are kept inside long answers and flattened in short ones,
// so nothing typed can start a new email header.
function clean(value, short) {
  let s = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  if (short) s = s.replace(/\s+/g, " ");
  return s.trim();
}

// True when the hidden honeypot field has anything in it. People never
// see that field; form-filling robots do.
export function isHoneypot(form) {
  return clean(form.get("website"), true) !== "";
}

// Checks the form and returns { ok: true, enquiry } or { ok: false, reason }.
export function readEnquiry(form) {
  const topicKey = clean(form.get("topic"), true);
  const topic = Object.prototype.hasOwnProperty.call(TOPICS, topicKey) ? TOPICS[topicKey] : null;
  if (!topic) return { ok: false, reason: "topic" };

  const name = clean(form.get("name"), true);
  const email = clean(form.get("email"), true);
  if (!name || name.length > 200) return { ok: false, reason: "name" };
  if (email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, reason: "email" };

  const answers = [];
  for (const [key, label, required, short] of topic.fields) {
    let value;
    if (key === "help") {
      const picked = form.getAll("help").map((v) => clean(v, true));
      if (picked.some((v) => !CHOICES.help.includes(v))) return { ok: false, reason: key };
      value = picked.join("; ");
    } else {
      value = clean(form.get(key), short);
      if (value && CHOICES[key] && !CHOICES[key].includes(value)) return { ok: false, reason: key };
    }
    if (value.length > (short ? MAX_SHORT : MAX_FIELD)) return { ok: false, reason: key };
    if (required && !value) return { ok: false, reason: key };
    answers.push([label, value]);
  }
  return { ok: true, enquiry: { topicKey, topic: topic.label, name, email, answers } };
}

export function subjectFor(enquiry) {
  return `Ask us | ${enquiry.topic} | ${enquiry.name}`.slice(0, 180);
}

export function bodyFor(enquiry) {
  const lines = [
    `Topic: ${enquiry.topic}`,
    `Name: ${enquiry.name}`,
    `Reply to: ${enquiry.email}`,
    "",
  ];
  for (const [label, value] of enquiry.answers) {
    if (value.includes("\n") || value.length > 70) {
      lines.push(`${label}:`, value, "");
    } else {
      lines.push(`${label}: ${value || "(left blank)"}`);
    }
  }
  lines.push(
    "",
    "--",
    "Sent from the Ask us form at https://aibhlinn.ai/ask.html.",
    "Reply to this email to answer the sender. The form keeps no copy.",
  );
  return lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

// ---------- MIME, written by hand so the Worker needs no packages ----------

function utf8Base64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// RFC 2047 encoded words, split on whole characters so no word passes 75.
export function encodeHeader(text) {
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  const words = [];
  let chunk = "";
  for (const ch of text) {
    const next = chunk + ch;
    if (new TextEncoder().encode(next).length > 45) {
      words.push(chunk);
      chunk = ch;
    } else {
      chunk = next;
    }
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${utf8Base64(w)}?=`).join("\r\n ");
}

function wrap76(b64) {
  return b64.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

// Builds the raw message. `to` is the routed inbox (a verified Email
// Routing destination), supplied as a secret so the address never sits in
// this public repository.
export function buildMime({ to, enquiry, now = new Date(), id = crypto.randomUUID() }) {
  const headers = [
    `From: ${encodeHeader(FROM_NAME)} <${FROM_ADDRESS}>`,
    `To: <${to}>`,
    `Reply-To: ${encodeHeader(enquiry.name.replace(/["<>]/g, ""))} <${enquiry.email}>`,
    `Subject: ${encodeHeader(subjectFor(enquiry))}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${id}@aibhlinn.ai>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "X-AibhlinnAI-Form: ask",
  ];
  return headers.join("\r\n") + "\r\n\r\n" + wrap76(utf8Base64(bodyFor(enquiry))) + "\r\n";
}
