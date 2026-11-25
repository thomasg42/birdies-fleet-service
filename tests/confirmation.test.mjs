// A successful booking or note hides its form. The confirmation must not be
// inside that form, or the customer sees the form vanish and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE } from '../site.config.mjs';
import * as core from '../src/assets/birdies-core.js';
import { createMock } from '../src/assets/booking-mock.js';
import { setControl } from '../src/assets/booking-dom.js';
import { bootSchedule } from '../src/assets/schedule-ui.js';
import { bootContact } from '../src/assets/contact-ui.js';
import { loadLinkedom } from '../tools/dev-deps.mjs';

const docs = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'docs');
const { parseHTML } = loadLinkedom();

function dom(file) {
  const { document } = parseHTML(readFileSync(join(docs, file), 'utf8'));
  document.hidden = false;
  return document;
}

// Shown means neither the element nor any ancestor carries [hidden].
function shown(el) {
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false;
  }
  return true;
}

const settle = () => new Promise((r) => setTimeout(r, 20));
const submit = (doc, form) => form.dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));

test('a successful booking shows its confirmation after the form hides', async () => {
  const now = core.parseLocal('2026-10-22T09:05');
  const mock = createMock({ now, nowKey: 'confirm-book', fresh: true });
  const fetchImpl = async (url, init = {}) => {
    const r = mock.handle((init.method || 'GET').toUpperCase(), String(url), init.body ? JSON.parse(init.body) : null, init.headers || {});
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
  const doc = dom('schedule/index.html');
  await bootSchedule(doc, {
    config: { api: '/api', phoneE164: SITE.phone.e164, rules: SITE.booking },
    core, now, search: '', timers: false, fetchImpl,
  });
  const form = doc.getElementById('book-form');
  setControl(form.querySelector('[name="service"]'), 'diesel-repair');
  form.querySelector('input[name="window"]').checked = true;
  form.querySelector('[name="vehicle"]').value = 'white diesel';
  form.querySelector('[name="location"]').value = 'Belgrade yard';
  form.querySelector('[name="name"]').value = 'Morgan Lee';
  form.querySelector('[name="phone"]').value = '4065550148';
  submit(doc, form);
  await settle();
  assert.equal(form.hidden, true, 'form hides after booking');
  assert.equal(shown(doc.getElementById('book-thanks')), true, 'confirmation visible');
  assert.match(doc.getElementById('book-thanks-label').textContent, /^Booked: /);
  assert.equal(shown(doc.getElementById('book-ics')), true, 'Add to calendar visible');
});

test('a successful note to Jay shows its confirmation after the form hides', async () => {
  const doc = dom('contact/index.html');
  const fetchImpl = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  bootContact(doc, { config: { leadEndpoint: '/leads', phoneE164: SITE.phone.e164 }, core, fetchImpl });
  const form = doc.getElementById('contact-form');
  setControl(form.querySelector('[name="type"]'), 'request-service');
  form.querySelector('[name="name"]').value = 'Morgan Lee';
  form.querySelector('[name="phone"]').value = '4065550148';
  form.querySelector('[name="details"]').value = 'Brakes grinding';
  submit(doc, form);
  await settle();
  assert.equal(form.hidden, true, 'form hides after sending');
  assert.equal(shown(doc.getElementById('contact-thanks')), true, 'confirmation visible');
});
