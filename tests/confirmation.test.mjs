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
  const posted = [];
  const fetchImpl = async (url, init = {}) => {
    posted.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  bootContact(doc, { config: { leadEndpoint: '/leads', phoneE164: SITE.phone.e164 }, core, fetchImpl });
  const form = doc.getElementById('contact-form');
  assert.equal(form.querySelector('[name="type"]').value, 'request-service', 'hidden type defaults to a service request');
  form.querySelector('[name="firstName"]').value = 'Morgan';
  form.querySelector('[name="lastName"]').value = 'Lee';
  form.querySelector('[name="email"]').value = 'morgan@example.com';
  form.querySelector('[name="phone"]').value = '4065550148';
  submit(doc, form);
  await settle();
  assert.equal(form.hidden, true, 'form hides after sending');
  assert.equal(shown(doc.getElementById('contact-thanks')), true, 'confirmation visible');
  assert.equal(posted.length, 1, 'posts once');
  assert.equal(posted[0].name, 'Morgan Lee', 'Worker still receives one full name');
  assert.equal(posted[0].email, 'morgan@example.com');
  assert.equal(posted[0].type, 'request-service');
});

test('the contact form asks first name, last name, email, phone, in that order, and nothing else', () => {
  const doc = dom('contact/index.html');
  const form = doc.getElementById('contact-form');
  const visible = [...form.querySelectorAll('input,select,textarea')]
    .filter((el) => !['hidden', 'checkbox'].includes(el.getAttribute('type') || ''))
    .filter((el) => shown(el) && !el.closest('[aria-hidden="true"]'))
    .filter((el) => el.getAttribute('name') !== 'website');
  assert.deepEqual(visible.map((el) => el.getAttribute('name')), ['firstName', 'lastName', 'email', 'phone']);
  for (const el of visible) assert.ok(el.hasAttribute('required'), `${el.getAttribute('name')} is required`);
  const consent = form.querySelector('[name="smsConsent"]');
  assert.ok(consent && !consent.hasAttribute('checked') && !consent.hasAttribute('required'), 'text consent stays optional and unchecked');
});

test('the contact form blocks a missing email before posting', async () => {
  const doc = dom('contact/index.html');
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return new Response('{}', { status: 200 }); };
  bootContact(doc, { config: { leadEndpoint: '/leads', phoneE164: SITE.phone.e164 }, core, fetchImpl });
  const form = doc.getElementById('contact-form');
  form.querySelector('[name="firstName"]').value = 'Morgan';
  form.querySelector('[name="lastName"]').value = 'Lee';
  form.querySelector('[name="phone"]').value = '4065550148';
  submit(doc, form);
  await settle();
  assert.equal(calls, 0, 'nothing posted without an email');
  assert.equal(form.hidden, false, 'form stays up so the customer can fix it');
});
