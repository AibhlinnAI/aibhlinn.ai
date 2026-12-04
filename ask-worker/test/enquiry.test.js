// Plain Node tests for the form rules: `npm test` in ask-worker.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMime, bodyFor, encodeHeader, isHoneypot, readEnquiry, subjectFor } from "../src/enquiry.js";

const form = (pairs) => new URLSearchParams(pairs);

const event = [
  ["topic", "events"], ["name", "Aoife Ní Bhriain"], ["email", "aoife@example.org"],
  ["organisation", "Example Org"], ["event", "Calm Conference, 3 to 4 March 2027"],
  ["people", "about 250"], ["help", "Planned breaks"], ["help", "Quiet space times"],
  ["more", "We have two rooms.\nOne is small."], ["website", ""],
];

test("an event enquiry reads every answer", () => {
  const r = readEnquiry(form(event));
  assert.equal(r.ok, true);
  assert.equal(r.enquiry.topic, "Neuro-affirming event support");
  assert.deepEqual(r.enquiry.answers.find(([l]) => l.startsWith("What they")), ["What they would like help with", "Planned breaks; Quiet space times"]);
  assert.equal(subjectFor(r.enquiry), "Ask us | Neuro-affirming event support | Aoife Ní Bhriain");
  const body = bodyFor(r.enquiry);
  assert.match(body, /Reply to: aoife@example.org/);
  assert.match(body, /Anything else:\nWe have two rooms.\nOne is small./);
});

test("the honeypot is caught", () => {
  assert.equal(isHoneypot(form([...event.filter(([k]) => k !== "website"), ["website", "http://spam.example"]])), true);
  assert.equal(isHoneypot(form(event)), false);
});

test("missing or bad answers are refused", () => {
  const without = (k) => form(event.filter(([key]) => key !== k));
  assert.equal(readEnquiry(without("event")).reason, "event");
  assert.equal(readEnquiry(without("name")).reason, "name");
  assert.equal(readEnquiry(form([...event.filter(([k]) => k !== "email"), ["email", "not an address"]])).reason, "email");
  assert.equal(readEnquiry(form([...event.filter(([k]) => k !== "topic"), ["topic", "toString"]])).reason, "topic");
  assert.equal(readEnquiry(form([...event, ["help", "Free pizza"]])).reason, "help");
  assert.equal(readEnquiry(form([["topic", "ai"], ["name", "A"], ["email", "a@b.co"], ["tasks", "x"], ["sensitive", "Maybe"]])).reason, "sensitive");
  assert.equal(readEnquiry(form([["topic", "hello"], ["name", "A"], ["email", "a@b.co"], ["message", "x".repeat(4001)]])).reason, "message");
});

test("nothing typed can add an email header", () => {
  const r = readEnquiry(form([["topic", "hello"], ["name", "Eve\r\nBcc: victim@example.com"], ["email", "eve@example.com"], ["message", "hi"]]));
  assert.equal(r.ok, true);
  assert.equal(r.enquiry.name, "Eve Bcc: victim@example.com");
  const bad = readEnquiry(form([["topic", "hello"], ["name", "Eve"], ["email", "eve@example.com\r\nBcc: x@example.com"], ["message", "hi"]]));
  assert.equal(bad.ok, false);
  const mime = buildMime({ to: "inbox@example.com", enquiry: r.enquiry, id: "test" });
  const head = mime.split("\r\n\r\n")[0];
  assert.doesNotMatch(head, /^Bcc:/m);
  assert.equal(head.split("\r\n").filter((l) => !l.startsWith(" ")).length, 10);
});

test("the raw message is well formed and decodes back to the body", () => {
  const r = readEnquiry(form(event));
  const mime = buildMime({ to: "inbox@example.com", enquiry: r.enquiry, now: new Date("2026-12-04T07:00:00Z"), id: "abc" });
  const [head, b64] = mime.split("\r\n\r\n");
  assert.match(head, /^From: =\?UTF-8\?B\?.+\?= <ask@aibhlinn\.ai>$/m);
  assert.match(head, /^To: <inbox@example\.com>$/m);
  assert.match(head, /^Reply-To: .+ <aoife@example\.org>$/m);
  assert.match(head, /^Date: Fri, 04 Dec 2026 07:00:00 \+0000$/m);
  assert.match(head, /^Message-ID: <abc@aibhlinn\.ai>$/m);
  for (const line of mime.split("\r\n")) assert.ok(line.length <= 998);
  const decoded = Buffer.from(b64.replace(/\s+/g, ""), "base64").toString("utf8");
  assert.equal(decoded, bodyFor(r.enquiry));
});

test("encoded header words stay short and decode back", () => {
  const text = "Ask us | Neuro-affirming event support | Aoife Ní Bhriain Ó Súilleabháin";
  const enc = encodeHeader(text);
  const words = enc.split("\r\n ");
  for (const w of words) assert.ok(w.length <= 75, w);
  const back = words.map((w) => Buffer.from(w.slice(10, -2), "base64").toString("utf8")).join("");
  assert.equal(back, text);
});
