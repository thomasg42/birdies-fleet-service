import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAIRS, SITE, liveTowns } from '../site.config.mjs';
import { PAGES } from '../src/pages.mjs';
import * as core from '../src/assets/birdies-core.js';
import { createMock } from '../src/assets/booking-mock.js';
import { setControl, val } from '../src/assets/booking-dom.js';
import { bootSchedule } from '../src/assets/schedule-ui.js';
import { bootFleet } from '../src/assets/fleet-ui.js';
import { bootReschedule } from '../src/assets/reschedule-ui.js';
import { bootOwner } from '../src/assets/owner-ui.js';
import { loadLinkedom } from '../tools/dev-deps.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const { parseHTML } = loadLinkedom();

function relPosix(from, file) {
  return relative(from, file).replace(/\\/g, '/');
}
function samePayload(disk, fresh, rel) {
  if (disk.equals(fresh)) return true;
  if (/\.(png|jpe?g|gif|webp|ico|woff2?)$/i.test(rel)) return false;
  return disk.toString('utf8').replace(/\r\n/g, '\n') === fresh.toString('utf8').replace(/\r\n/g, '\n');
}
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
function words(text) {
  return text.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, ' and ').replace(/&[^;]+;/g, ' ').split(/\s+/).filter(Boolean);
}
function grams(text) {
  const list = words(text).map((w) => w.toLowerCase().replace(/[^a-z0-9-]/g, '')).filter(Boolean);
  const out = [];
  for (let i = 0; i <= list.length - 5; i += 1) out.push(list.slice(i, i + 5).join(' '));
  return out;
}
function visible(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}
function htmlFiles() {
  return walk(docs).filter((f) => f.endsWith('.html') && !f.endsWith(SITE.googleProof));
}
function lum(hex) {
  const n = hex.replace('#', '');
  const ch = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('docs matches a fresh production build', () => {
  const out = mkdtempSync(join(tmpdir(), 'birdies-build-'));
  try {
    execFileSync(process.execPath, ['build.mjs', '--out', out], { cwd: root, stdio: 'pipe' });
    const fresh = walk(out).map((f) => relPosix(out, f)).sort();
    const have = walk(docs).map((f) => relPosix(docs, f)).sort();
    assert.deepEqual(have, fresh);
    for (const rel of fresh) {
      assert.equal(samePayload(readFileSync(join(docs, rel)), readFileSync(join(out, rel)), rel), true, rel);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('dev build refuses docs/', () => {
  assert.throws(() => {
    execFileSync(process.execPath, ['build.mjs', '--dev', '--out', docs], { cwd: root, stdio: 'pipe' });
  });
});

test('production docs have no dev mock strings', () => {
  const blob = walk(docs).map((f) => readFileSync(f, 'utf8')).join('\n');
  for (const needle of ['booking-mock', '1111', 'DEMO DATA', 'dev-outbox', 'DEMO']) {
    assert.equal(blob.includes(needle), false, needle);
  }
  assert.equal(existsSync(join(docs, 'assets/booking-mock.js')), false);
  assert.equal(existsSync(join(docs, 'assets/dev-boot.js')), false);
});

test('seo contract, one h1, launched noindex, links and assets', () => {
  const titles = new Set();
  const descriptions = new Set();
  for (const file of htmlFiles()) {
    const html = readFileSync(file, 'utf8');
    assert.match(html, /lang="en-US"/);
    const title = html.match(/<title>([^<]*)<\/title>/)[1];
    const desc = html.match(/name="description" content="([^"]*)"/)[1];
    assert.ok(title.length <= 60, title);
    assert.ok(desc.length >= 110 && desc.length <= 160, `${desc.length} ${file}`);
    assert.equal(titles.has(title), false, title);
    assert.equal(descriptions.has(desc), false, desc);
    titles.add(title);
    descriptions.add(desc);
    assert.match(html, /rel="canonical"/);
    assert.match(html, /property="og:image"/);
    assert.match(html, /name="twitter:card"/);
    // Sign-in, reschedule and the 404 page stay out of Google even after launch.
    const hidden = !SITE.launched || /(?:404\.html|(?:fleet-login|fleet-admin|reschedule)[\\/]index\.html)$/.test(file);
    assert.match(html, hidden ? /content="noindex, nofollow"/ : /content="index, follow"/, file);
    const h1s = html.match(/<h1\b/g) || [];
    assert.equal(h1s.length, 1, file);
    assert.match(html, /tel:\+14355314127/);
    assert.match(html, /sms:/);
    assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic/);
    for (const block of html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || []) {
      const raw = block.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
      JSON.parse(raw);
    }
    const dir = dirname(file);
    const hrefs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    for (const href of hrefs) {
      if (/^(tel:|sms:|mailto:|#|data:)/.test(href)) continue;
      if (/^https?:/.test(href)) {
        const decoded = href.replace(/&amp;/g, '&');
        if (Object.values(SITE.photos).some((photo) => photo.source === decoded)) continue;
        const external = new URL(decoded);
        if (external.protocol === 'https:' && external.hostname === 'www.google.com' && external.pathname === '/maps/embed') continue;
        if (Object.values(SITE.social || {}).includes(decoded)) continue;
        assert.ok(href.startsWith(`${SITE.url}/`), href);
        continue;
      }
      const clean = href.split('#')[0].split('?')[0];
      const url = new URL(clean, `http://local/${relPosix(docs, dir)}/`);
      let rel = decodeURIComponent(url.pathname).replace(/^\//, '');
      if (rel.endsWith('/')) rel += 'index.html';
      if (rel === '') rel = 'index.html';
      const target = join(docs, rel);
      assert.equal(existsSync(target), true, `${file} -> ${href}`);
    }
  }
});

test('AutoRepair schema stays inside confirmed fields', () => {
  const towns = liveTowns().map((t) => t.name).sort();
  for (const file of htmlFiles()) {
    const html = readFileSync(file, 'utf8');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const repair = blocks.filter((b) => b['@type'] === 'AutoRepair');
    const rel = relPosix(docs, file);
    const allowed = rel === 'index.html' || rel.startsWith('schedule/') || rel.startsWith('contact/');
    assert.equal(repair.length, allowed ? 1 : 0, rel);
    for (const node of repair) {
      assert.equal(node.name, SITE.name);
      assert.equal(node.alternateName, 'Birdie’s');
      assert.equal(node.telephone, '+1-435-531-4127');
      assert.equal(node.slogan, 'Keep Exploring');
      assert.equal(node.founder.name, 'Jay Smith');
      assert.equal(node.address.addressRegion, 'MT');
      assert.equal(node.address.addressCountry, 'US');
      assert.equal(node.address.streetAddress, undefined);
      assert.deepEqual(node.areaServed.map((t) => t.name).sort(), towns);
      for (const key of ['priceRange', 'openingHours', 'aggregateRating', 'review', 'geo', 'logo']) {
        assert.equal(node[key], undefined, key);
      }
      assert.deepEqual(node.image, Object.values(SITE.photos).filter(p=>p.real).slice(0,6).map(p=>SITE.url+'/assets/'+p.src));
      assert.equal(node.legalName, 'Birdie’s Fleet Service & Backcountry Repair LLC');
      assert.deepEqual(node.openingHoursSpecification, [{
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        opens: '00:00',
        closes: '23:59',
      }]);
      assert.deepEqual(node.sameAs, Object.values(SITE.social).filter(Boolean).length ? Object.values(SITE.social).filter(Boolean) : undefined);
      assert.equal(node.hasOfferCatalog.itemListElement.length, 4);
    }
  }
});

test('every page footer shows LLC name, hours, and social slots', () => {
  for (const file of htmlFiles()) {
    const html = readFileSync(file, 'utf8');
    if (!html.includes('class="site-footer"')) continue;
    const rel = relPosix(docs, file);
    assert.match(html, /Backcountry Repair LLC<\/small>/, rel);
    assert.match(html, /Open 24 hours, every day<\/p>/, rel);
    assert.match(html, /class="wrap foot-legal">© Birdie’s Fleet Service &amp; Backcountry Repair LLC</, rel);
    if (SITE.social.facebook) assert.ok(html.includes(`href="${SITE.social.facebook}"`), rel);
    else assert.doesNotMatch(html, />Facebook</, rel);
    if (SITE.social.instagram) assert.ok(html.includes(`href="${SITE.social.instagram}"`), rel);
    else assert.match(html, /Instagram: coming soon/, rel);
  }
});

test('photographic surfaces replace all cartoon placeholders', () => {
  const home = readFileSync(join(docs, 'index.html'), 'utf8');
  for (const file of htmlFiles()) {
    const html = readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /<use href="#birdies-dog"|id="birdies-dog"|<svg class="forest-scene/);
    if (html.includes('class="google-map"')) {
      const { document } = parseHTML(html);
      const frame = document.querySelector('iframe.google-map');
      assert.equal(new URL(frame.getAttribute('data-map-mobile') || frame.getAttribute('src')).hostname, 'www.google.com');
      assert.match(frame.getAttribute('title'), /Southwest Montana/);
      assert.equal(frame.getAttribute('loading'), 'lazy');
      assert.doesNotMatch(html, /data-route-line|data-route-dot/);
    }
    const { document } = parseHTML(html);
    for (const img of document.querySelectorAll('.stock-photo img')) {
      assert.match(img.getAttribute('alt'), /^Stock photograph:/);
      assert.ok(Number(img.getAttribute('width')) > 0 && Number(img.getAttribute('height')) > 0);
    }
  }
  assert.match(home, /hero\/red-gmc-2026-12-14-poster.webp/);
  const photoFiles = walk(join(docs, 'assets/photos'));
  for (const file of photoFiles) assert.ok(statSync(file).size <= (file.includes('hero') || file.includes('forest-road') ? 200000 : 150000), file);
  assert.equal(readFileSync(join(docs, 'assets/og.png')).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('hero supplies both scroll formats and a static poster', () => {
  const html = readFileSync(join(docs, 'index.html'), 'utf8');
  assert.match(html, /data-hero-slot="rescue-review"/);
  assert.match(html, /fetchpriority="high"/);
  assert.match(html, /<h1>[^<]*Southwest Montana[^<]*<\/h1>/);
  assert.match(html, /Book a time/);
  const { document } = parseHTML(html);
  const video = document.querySelector('[data-hero-video]');
  assert.ok(video.getAttribute('data-src-16x9'));
  assert.match(video.getAttribute('data-src-16x9'), /red-gmc-2026-12-14-desktop\.mp4/);
  assert.match(video.getAttribute('data-src-9x16'), /red-gmc-2026-12-14-phone\.mp4/);
  assert.doesNotMatch(html, /autoplay/);
});

test('hero copy starts where the scroll version puts it, so the headline never jumps', () => {
  const css = readFileSync(join(docs, 'assets/site.css'), 'utf8');
  const start = 'html.js-motion .hero[data-hero-slot="rescue-review"]';
  assert.ok(css.includes(`${start} .hero-stage { min-height:calc(100svh - var(--header-h)); }`));
  assert.ok(css.includes(`${start} .hero-inner { align-self:stretch; display:flex; flex-direction:column; justify-content:flex-end; }`));
  assert.ok(css.includes(`@media (min-width:900px) { ${start} .hero-inner { justify-content:flex-start; } }`));
  assert.match(css, /\.hero\.is-scrub \.hero-inner \{[^}]*justify-content:flex-end; padding-block:2rem; \}/);
});

test('town and service copy length, doorway overlap, confirms', () => {
  const towns = [];
  for (const file of htmlFiles()) {
    const html = readFileSync(file, 'utf8');
    const local = html.match(/data-local-copy[^>]*>([\s\S]*?)<\/div>/);
    const service = html.match(/data-service-copy[^>]*>([\s\S]*?)<\/div>/);
    if (local) {
      const count = words(local[1]).length;
      assert.ok(count >= 300, `${file} ${count}`);
      towns.push({ file, text: local[1], confirm: /data-confirm="true"/.test(local[0]) });
    }
    if (service) assert.ok(words(service[1]).length >= 600, file);
  }
  assert.equal(towns.length, 10);
  const confirmed = towns.filter((t) => t.confirm).map((t) => t.file);
  assert.deepEqual(confirmed, []);
  const blob = towns.map((t) => t.text).join('\n');
  assert.equal(/(?:J|Jay) has confirmed|this town is confirmed/i.test(blob), false);
  for (let i = 0; i < towns.length; i += 1) {
    for (let j = i + 1; j < towns.length; j += 1) {
      const A = new Set(grams(towns[i].text));
      const B = new Set(grams(towns[j].text));
      let shared = 0;
      for (const g of A) if (B.has(g)) shared += 1;
      const ratio = shared / Math.min(A.size, B.size);
      assert.ok(ratio <= 0.4, `${towns[i].file} ${towns[j].file} ${ratio}`);
    }
  }
});

test('visitor text does not explain the website', () => {
  const banned = /this page|this website|this site|in writing|stand-in|will not invent|confirm the scope/i;
  for (const file of htmlFiles()) {
    const text = visible(readFileSync(file, 'utf8'));
    assert.equal(banned.test(text), false, `${file} ${text.match(banned)}`);
  }
});

// Hours left this list 2026-10-31: Jay confirmed Mon to Fri, 8 to 4 by text (product-facts.md).
test('claims, phones, and dashes stay out of visitor text', () => {
  const banned = /\b(24\/7|same-day|guarantee|guaranteed|warranty|certified|licensed|\base\b|bonded|towing|\btow\b|best|top-rated|testimonial|testimonials|\breviews?\b|\bstars?\b|ford|f-350|f350|\bprice\b|\bprices\b|\$)\b/i;
  for (const file of htmlFiles()) {
    const text = visible(readFileSync(file, 'utf8'));
    assert.equal(banned.test(text), false, `${file} ${text.match(banned)}`);
    assert.equal(/[\u2013\u2014]/.test(text), false, file);
    const phones = text.match(/\+?\d[\d().\-\s]{8,}\d/g) || [];
    for (const phone of phones) {
      const digits = phone.replace(/\D/g, '');
      assert.ok(digits.endsWith('4355314127'), phone);
    }
  }
});

test('contrast pairs pass AA for small text', () => {
  for (const [fg, bg, size] of PAIRS) {
    const need = size === 'large' ? 3 : 4.5;
    assert.ok(ratio(fg, bg) >= need, `${fg} on ${bg} ${ratio(fg, bg)}`);
  }
});

test('words on the light reading sections stay readable over the seasonal scenery', () => {
  // 2027-01-01: the dark scenery wash also landed on the light sections, so phones showed dark text on dark grey.
  // Google's accessibility score stayed at 100: it does not judge text over a gradient or picture.
  const css = readFileSync(join(docs, 'assets/site.css'), 'utf8');
  const rule = css.match(/\.section:has\(\[data-service-copy\]\) > \.seasonal-backdrop::after, \.page-marketing \.section:has\(\[data-local-copy\]\) > \.seasonal-backdrop::after \{ background:var\(--bone\); opacity:([.\d]+); \}/);
  assert.ok(rule, 'the light wash is missing');
  assert.ok(css.indexOf(rule[0]) > css.indexOf('.seasonal-backdrop::after { opacity:.8; }'), 'the light wash must come after the dark one');
  const hex = (name) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (top, under, a) => '#' + rgb(top).map((v, i) => Math.round(v * a + rgb(under)[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
  for (const dark of css.match(/--season-dark:(#[0-9a-f]{6})/g).map((x) => x.split(':')[1])) {
    const worst = mix(hex('bone'), dark, Number(rule[1]));
    assert.ok(ratio(hex('ink'), worst) >= 7, `${hex('ink')} on ${worst}: ${ratio(hex('ink'), worst)}`);
  }
});

test('script budget and privacy and consent', () => {
  const byte = (name) => statSync(join(docs, 'assets', name)).size;
  const sum = (names) => names.reduce((n, name) => n + byte(name), 0);
  const base = ['site.js', 'chrome.js'];
  assert.ok(sum(base) < 45000);
  assert.ok(sum([...base, 'birdies-core.js', 'booking-api.js', 'booking-dom.js', 'schedule-ui.js']) < 45000);
  assert.ok(sum([...base, 'birdies-core.js', 'booking-api.js', 'booking-dom.js', 'fleet-ui.js']) < 45000);
  assert.ok(byte('site.css') < 60000);
  for (const file of htmlFiles()) assert.ok(statSync(file).size < 60000, file);
  const privacy = readFileSync(join(docs, 'privacy/index.html'), 'utf8');
  for (const phrase of ['Msg &amp; data rates may apply', 'Reply STOP to opt out', 'Reply HELP for help', 'We do not sell or share your mobile number or text-message consent with third parties or affiliates for marketing.']) {
    assert.ok(privacy.includes(phrase), phrase);
  }
  const schedule = readFileSync(join(docs, 'schedule/index.html'), 'utf8');
  assert.match(schedule, /name="smsConsent"[^>]*type="checkbox"/);
  assert.doesNotMatch(schedule, /name="smsConsent"[^>]*checked/);
  const robots = readFileSync(join(docs, 'robots.txt'), 'utf8');
  if (SITE.launched) {
    assert.match(robots, /Allow: \//);
    assert.ok(robots.includes(`Sitemap: ${SITE.url}/sitemap.xml`));
  } else {
    assert.match(robots, /Disallow: \//);
  }
  if (SITE.customDomain) {
    assert.equal(readFileSync(join(docs, 'CNAME'), 'utf8').trim(), SITE.customDomain);
    assert.equal(SITE.url, `https://${SITE.customDomain}`);
  } else {
    assert.equal(existsSync(join(docs, 'CNAME')), false);
  }
  const sitemap = readFileSync(join(docs, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /privacy\//);
  assert.doesNotMatch(sitemap, /fleet-login|fleet-admin|reschedule|404/);
  const indexable = PAGES.filter((p) => p.inSitemap !== false && !p.noindex).length;
  assert.equal((sitemap.match(/<loc>/g) || []).length, indexable);
});

test('booking rules match the Denver cases', () => {
  const thu = core.parseLocal('2026-10-22T09:05');
  const sat = core.earliestPublicStart(thu);
  assert.equal(core.toOffsetIso(sat).startsWith('2026-10-26T08:00:00-06'), true);
  const late = core.parseLocal('2026-10-22T23:59');
  assert.equal(core.toOffsetIso(core.earliestPublicStart(late)).startsWith('2026-10-26T08:00:00-06'), true);
  const fri = core.parseLocal('2026-10-23T00:01');
  assert.equal(core.toOffsetIso(core.earliestPublicStart(fri)).startsWith('2026-10-26T08:00:00-06'), true);
  const offset1 = core.earliestPublicStart(thu, { ...core.DEFAULT_RULES, publicFirstDayOffset: 1 });
  assert.equal(core.toOffsetIso(offset1).startsWith('2026-10-23T10:00:00-06'), true);
  assert.equal(core.toOffsetIso(core.zonedTime(2026, 10, 31, 8, 0)).includes('-06:00'), true);
  assert.equal(core.toOffsetIso(core.zonedTime(2026, 11, 2, 8, 0)).includes('-07:00'), true);
  // Fleet: any window starting at least an hour out, same day included.
  assert.equal(core.DEFAULT_RULES.fleetLeadMinutes, 60);
  assert.equal(core.toOffsetIso(core.fleetEarliestStart(core.parseLocal('2026-10-22T06:55'))).startsWith('2026-10-22T08:00:00-06'), true);
  assert.equal(core.toOffsetIso(core.fleetEarliestStart(core.parseLocal('2026-10-22T07:00'))).startsWith('2026-10-22T08:00:00-06'), true);
  assert.equal(core.toOffsetIso(core.fleetEarliestStart(core.parseLocal('2026-10-22T07:01'))).startsWith('2026-10-22T10:00:00-06'), true);
  assert.equal(core.toOffsetIso(core.fleetEarliestStart(core.parseLocal('2026-10-22T07:45'))).startsWith('2026-10-22T10:00:00-06'), true);
  assert.equal(core.labelWindow(8, 10), '8 to 10 AM');
  assert.equal(core.labelWindow(10, 12), '10 AM to 12 PM');
  assert.equal(core.labelWindow(12, 14), '12 to 2 PM');
  const bump = core.bumpOptions(thu, core.DEFAULT_RULES, '2026-10-22T12:00');
  assert.equal(bump[0].id, '2026-10-22T14:00');
  assert.match(bump[0].label, /2 to 4 PM/);
  assert.equal(bump[1].id, '2026-10-23T08:00');
  assert.equal(core.isWorkDay(core.parseLocal('2026-10-25T12:00')), false);
  // Saturday is fleet only: fleet sees Sat 10-24, the public and bump offers skip it.
  const friLate = core.parseLocal('2026-10-23T15:00');
  assert.equal(core.toOffsetIso(core.fleetEarliestStart(friLate)).startsWith('2026-10-24T08:00:00-06'), true);
  const fleetSat = core.fleetWindows(friLate).filter((w) => w.date === '2026-10-24');
  assert.deepEqual(fleetSat.map((w) => w.id.slice(11)), ['08:00', '10:00', '12:00', '14:00']);
  assert.equal(core.fleetWindows(friLate).some((w) => w.date === '2026-10-25'), false);
  assert.equal(core.publicWindows(thu).some((w) => w.date.endsWith('-24') || w.date.endsWith('-31')), false);
  assert.equal(core.bumpOptions(friLate, core.DEFAULT_RULES, '2026-10-26T08:00')[0].id, '2026-10-26T10:00');
});

test('mock books, bumps, locks, and reschedules', () => {
  const now = core.parseLocal('2026-10-22T09:05');
  const mock = createMock({ now, nowKey: 'case-a', fresh: true });
  const open = mock.handle('GET', '/api/availability', null, {}).body.days.flatMap((d) => d.windows).find((w) => w.state === 'open');
  assert.equal(open.id, '2026-10-26T08:00');
  const booked = mock.handle('POST', '/api/bookings', {
    service: 'mobile-repair', vehicle: 'tan pickup', windowId: open.id, location: 'Bozeman driveway',
    name: 'Casey Brooks', phone: '4065550142', email: '', smsConsent: false, website: '',
  }, {});
  assert.equal(booked.status, 201);
  assert.equal(booked.body.ok, true);
  const login = mock.handle('POST', '/api/fleet/login', { fleetId: 'demo', pin: '1111' }, {});
  assert.equal(login.status, 200);
  const token = login.body.token;
  const bumped = mock.handle('POST', '/api/fleet/bookings', {
    windowId: open.id, service: 'fleet-maintenance', unit: '12', location: 'yard',
    details: 'no crank', contactName: 'Pat', contactPhone: '4065550160', override: true,
  }, { Authorization: `Bearer ${token}` });
  assert.equal(bumped.status, 201);
  const drafts = mock.state.outbox.filter((row) => row.kind === 'FLEET_OVERRIDE' || row.kind === 'BUMP');
  assert.equal(drafts.length, 2);
  const link = drafts.find((row) => row.kind === 'BUMP').text;
  const tokenMatch = link.match(/[?&]t=([^&\s]+)/);
  assert.ok(tokenMatch);
  const view = mock.handle('GET', `/api/reschedule?t=${tokenMatch[1]}`, null, {});
  assert.equal(view.body.state, 'open');
  assert.equal(view.body.options.length, 2);
  const picked = mock.handle('POST', '/api/reschedule', { token: tokenMatch[1], windowId: view.body.options[0].id }, {});
  assert.equal(picked.status, 200);
  assert.equal(picked.body.state, 'done');
  assert.ok(mock.state.outbox.some((row) => row.kind === 'RESCHEDULED'));
  const again = mock.handle('POST', '/api/reschedule', { token: tokenMatch[1], windowId: view.body.options[1].id }, {});
  assert.equal(again.status, 410);
  const bad = createMock({ now, nowKey: 'case-b', fresh: true });
  for (let i = 0; i < 4; i += 1) assert.equal(bad.handle('POST', '/api/fleet/login', { fleetId: 'demo', pin: '0000' }, {}).status, 401);
  const locked = bad.handle('POST', '/api/fleet/login', { fleetId: 'demo', pin: '0000' }, {});
  assert.equal(locked.status, 429);
  assert.equal(locked.body.retryAfter, 15);
});

function dom(file) {
  const html = readFileSync(join(docs, file), 'utf8');
  const { document } = parseHTML(html);
  document.hidden = false;
  return document;
}

test('schedule request mode never says booked', async () => {
  const doc = dom('schedule/index.html');
  await bootSchedule(doc, {
    config: { api: '', phoneE164: SITE.phone.e164, rules: SITE.booking },
    core, now: core.parseLocal('2026-10-22T09:05'), search: '?service=mobile-repair', timers: false,
  });
  assert.equal(doc.getElementById('book-title').textContent, 'Request a time');
  assert.match(doc.getElementById('book-intro').textContent, /Monday, October 26/);
  const form = doc.getElementById('book-form');
  assert.equal(val(form, 'service'), 'mobile-repair');
  const radio = form.querySelector('input[name="window"]:not([disabled])');
  radio.checked = true;
  form.querySelector('[name="vehicle"]').value = 'tan pickup';
  form.querySelector('[name="location"]').value = 'Bozeman driveway';
  form.querySelector('[name="name"]').value = 'Casey Brooks';
  form.querySelector('[name="phone"]').value = '4065550142';
  form.querySelector('[name="website"]').value = 'http://spam.example';
  form.dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(doc.getElementById('book-handoff').hidden, true);
  form.querySelector('[name="website"]').value = '';
  form.dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(doc.getElementById('book-handoff').hidden, false);
  assert.match(doc.getElementById('book-msg').textContent, /Last step: send it to Jay/);
  assert.equal(doc.getElementById('book-thanks').hidden, true);
  assert.doesNotMatch(doc.body.textContent, /You're booked/);
});

test('live schedule keeps fields on 409 and posts once', async () => {
  const doc = dom('schedule/index.html');
  let posts = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET') {
      return new Response(JSON.stringify({
        ok: true,
        days: [{ date: '2026-10-26', label: 'Monday, October 26', windows: [{ id: '2026-10-26T08:00', label: '8 to 10 AM', full: 'Monday, October 26, 8 to 10 AM', state: 'open', start: '2026-10-26T14:00:00.000Z', end: '2026-10-26T16:00:00.000Z' }] }],
      }), { status: 200 });
    }
    posts += 1;
    if (posts === 1) await gate;
    return new Response(JSON.stringify({ ok: false, error: 'window_taken', availability: { days: [] } }), { status: 409 });
  };
  await bootSchedule(doc, {
    config: { api: '/api', phoneE164: SITE.phone.e164, rules: SITE.booking },
    core, now: core.parseLocal('2026-10-22T09:05'), search: '', timers: false, fetchImpl,
  });
  const form = doc.getElementById('book-form');
  setControl(form.querySelector('[name="service"]'), 'diesel-repair');
  form.querySelector('input[name="window"]').checked = true;
  form.querySelector('[name="vehicle"]').value = 'white diesel';
  form.querySelector('[name="location"]').value = 'Belgrade yard';
  form.querySelector('[name="name"]').value = 'Morgan Lee';
  form.querySelector('[name="phone"]').value = '4065550148';
  const event = new doc.defaultView.Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(event);
  form.dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(posts, 1);
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(form.querySelector('[name="vehicle"]').value, 'white diesel');
  assert.match(doc.getElementById('book-msg').textContent, /still here/);
});

test('fleet dialog and reschedule fail closed', async () => {
  const now = core.parseLocal('2026-10-22T09:05');
  const mock = createMock({ now, nowKey: 'ui-fleet', fresh: true });
  const fetchImpl = async (url, init = {}) => {
    const result = mock.handle((init.method || 'GET').toUpperCase(), String(url), init.body ? JSON.parse(init.body) : null, init.headers || {});
    return new Response(JSON.stringify(result.body), { status: result.status });
  };
  const doc = dom('fleet-login/index.html');
  await bootFleet(doc, { config: { api: '/api', phoneE164: SITE.phone.e164, rules: SITE.booking }, core, now, search: '', fetchImpl });
  const login = doc.getElementById('fleet-login');
  login.querySelector('[name="fleetId"]').value = 'nope';
  login.querySelector('[name="pin"]').value = '0000';
  login.dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 10));
  assert.match(doc.getElementById('fleet-msg').textContent, /didn't match/);
  login.querySelector('[name="fleetId"]').value = 'demo';
  login.querySelector('[name="pin"]').value = '1111';
  login.dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(doc.getElementById('fleet-board').hidden, false);
  const booked = [...doc.querySelectorAll('[data-state="booked"]')][0];
  assert.ok(booked);
  booked.dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
  const dialog = doc.getElementById('bump-dialog');
  assert.equal(dialog.hasAttribute('open') || dialog.open, true);
  assert.match(doc.getElementById('bump-copy').textContent, /Are you sure|Another customer has/);
  assert.match(doc.getElementById('bump-copy').textContent, /something came up/);
  doc.getElementById('bump-no').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
  assert.equal(dialog.hasAttribute('open') || dialog.open, false);

  const res = dom('reschedule/index.html');
  await bootReschedule(res, { config: { api: '', phoneE164: SITE.phone.e164, phoneDisplay: SITE.phone.display }, core, now, search: '' });
  assert.match(res.getElementById('reschedule-view').textContent, /Call or text Jay/);
});

test("Jay's fleet list page: PIN, add with a suggested Fleet ID, share text, new PIN, turn off", async () => {
  const accounts = [];
  const posts = [];
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api/, '');
    const body = init.body ? JSON.parse(init.body) : null;
    const authed = (init.headers || {}).Authorization === 'Bearer owner-token';
    if (path === '/owner/login') return body.pin === '246810' ? reply(200, { ok: true, token: 'owner-token' }) : reply(401, { ok: false, error: 'bad_login' });
    if (!authed) return reply(401, { ok: false, error: 'unauthorized' });
    if (path === '/owner/fleet' && !body) return reply(200, { ok: true, accounts: accounts.map((a) => ({ ...a })) });
    posts.push(body);
    const found = accounts.find((a) => a.id === body.id);
    if (found) Object.assign(found, { name: body.name, active: body.active !== false });
    else accounts.push({ id: body.id, name: body.name, active: true });
    return reply(200, { ok: true, id: body.id, name: body.name, active: body.active !== false });
  };
  const doc = dom('fleet-admin/index.html');
  assert.match(doc.querySelector('meta[name="robots"]').getAttribute('content'), /noindex/);
  await bootOwner(doc, { config: { api: '/api' }, core, now: new Date(), search: '', fetchImpl });
  const tick = () => new Promise((r) => setTimeout(r, 10));
  const fire = (el, type) => el.dispatchEvent(new doc.defaultView.Event(type, { bubbles: true, cancelable: true }));
  const login = doc.getElementById('owner-login');
  login.querySelector('[name="pin"]').value = '000000';
  fire(login, 'submit');
  await tick();
  assert.match(doc.getElementById('owner-msg').textContent, /didn't match/);
  assert.equal(doc.getElementById('owner-app').hidden, true);
  login.querySelector('[name="pin"]').value = '246810';
  fire(login, 'submit');
  await tick();
  assert.equal(doc.getElementById('owner-app').hidden, false);
  assert.equal(login.querySelector('[name="pin"]').value, '', 'the PIN is cleared from the field');
  assert.match(doc.getElementById('owner-list').textContent, /No fleet clients yet/);

  const form = doc.getElementById('owner-add');
  form.querySelector('[name="name"]').value = 'Gallatin Gravel Co.';
  fire(form.querySelector('[name="name"]'), 'input');
  assert.equal(form.querySelector('[name="id"]').value, 'gallatin-gravel-co');
  form.querySelector('[name="pin"]').value = '1357';
  fire(form, 'submit');
  await tick();
  assert.deepEqual(posts[0], { id: 'gallatin-gravel-co', name: 'Gallatin Gravel Co.', pin: '1357' });
  assert.equal(doc.getElementById('owner-share').hidden, false);
  assert.equal(doc.getElementById('owner-share-text').value, `Birdie's fleet login: ${SITE.url}/fleet-login/ Fleet ID: gallatin-gravel-co PIN: 1357`);
  assert.match(doc.getElementById('owner-share-sms').getAttribute('href'), /^sms:\?&body=Birdie/);
  assert.match(doc.getElementById('owner-list').textContent, /Gallatin Gravel Co\. · Fleet ID gallatin-gravel-co/);
  assert.equal(form.querySelector('[name="pin"]').value, '', 'form is cleared after saving');

  form.querySelector('[name="name"]').value = 'Copycat';
  form.querySelector('[name="id"]').value = 'gallatin-gravel-co';
  form.querySelector('[name="pin"]').value = '9999';
  fire(form, 'submit');
  await tick();
  assert.match(doc.getElementById('owner-msg').textContent, /already taken/);
  assert.equal(posts.length, 1, 'never overwrites another fleet client');

  fire(doc.querySelector('[data-pin="gallatin-gravel-co"]'), 'click');
  assert.match(doc.getElementById('owner-form-title').textContent, /New PIN for Gallatin Gravel Co\./);
  assert.equal(form.querySelector('[name="id"]').hasAttribute('readonly'), true);
  form.querySelector('[name="pin"]').value = '2468';
  fire(form, 'submit');
  await tick();
  assert.deepEqual(posts[1], { id: 'gallatin-gravel-co', name: 'Gallatin Gravel Co.', pin: '2468', active: true });
  assert.match(doc.getElementById('owner-msg').textContent, /old PIN no longer works/);

  fire(doc.querySelector('[data-toggle="gallatin-gravel-co"]'), 'click');
  await tick();
  assert.deepEqual(posts[2], { id: 'gallatin-gravel-co', name: 'Gallatin Gravel Co.', active: false });
  assert.match(doc.getElementById('owner-list').textContent, /OFF/);
  assert.match(doc.querySelector('[data-toggle="gallatin-gravel-co"]').textContent, /Turn on/);
});

test('fleet sign-in: the form really hides, welcome popup, VIP heading, sign out resets', async () => {
  // form/.stack/.btn set display, which beats the hidden attribute unless this rule exists.
  assert.match(readFileSync(join(root, 'src', 'assets', 'site.css'), 'utf8'), /\[hidden\] \{ display: none !important; \}/);
  const now = core.parseLocal('2026-10-22T09:05');
  const mock = createMock({ now, nowKey: 'ui-welcome', fresh: true });
  const fetchImpl = async (url, init = {}) => {
    const result = mock.handle((init.method || 'GET').toUpperCase(), String(url), init.body ? JSON.parse(init.body) : null, init.headers || {});
    return new Response(JSON.stringify(result.body), { status: result.status });
  };
  const doc = dom('fleet-login/index.html');
  await bootFleet(doc, { config: { api: '/api', phoneE164: SITE.phone.e164, rules: SITE.booking }, core, now, search: '', fetchImpl });
  const fire = (el, type) => el.dispatchEvent(new doc.defaultView.Event(type, { bubbles: true, cancelable: true }));
  const isOpen = (d) => d.hasAttribute('open') || d.open === true;
  const login = doc.getElementById('fleet-login');
  const welcome = doc.getElementById('fleet-welcome');
  assert.equal(isOpen(welcome), false);
  login.querySelector('[name="fleetId"]').value = 'nope';
  login.querySelector('[name="pin"]').value = '0000';
  fire(login, 'submit');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(isOpen(welcome), false);
  assert.equal(doc.getElementById('fleet-title').textContent, 'Fleet client login');
  login.querySelector('[name="fleetId"]').value = 'demo';
  login.querySelector('[name="pin"]').value = '1111';
  fire(login, 'submit');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(login.hidden, true);
  assert.equal(doc.getElementById('fleet-board').hidden, false);
  assert.equal(isOpen(welcome), true);
  assert.match(welcome.textContent, /Sign-in successful/);
  assert.equal(doc.getElementById('fleet-welcome-title').textContent, 'Welcome, Demo Fleet');
  assert.match(welcome.textContent, /Welcome to the VIP section\./);
  assert.equal(doc.getElementById('fleet-title').textContent, 'Welcome to the VIP section');
  assert.match(doc.getElementById('fleet-lead').textContent, /Signed in as Demo Fleet\. Pick a time below\./);
  assert.match(doc.getElementById('fleet-msg').textContent, /Sign-in successful/);
  assert.ok(doc.querySelectorAll('[data-window-id]').length > 0);
  fire(doc.getElementById('fleet-welcome-go'), 'click');
  assert.equal(isOpen(welcome), false);
  fire(doc.getElementById('fleet-signout'), 'click');
  assert.equal(login.hidden, false);
  assert.equal(doc.getElementById('fleet-board').hidden, true);
  assert.equal(doc.getElementById('fleet-title').textContent, 'Fleet client login');
  assert.match(doc.getElementById('fleet-lead').textContent, /Sign in to see the board/);
});

test('fleet and owner sign-ins can be saved by the phone', async () => {
  const doc = dom('fleet-login/index.html');
  const fid = doc.querySelector('#fleet-login [name="fleetId"]');
  const pin = doc.querySelector('#fleet-login [name="pin"]');
  assert.equal(fid.getAttribute('autocomplete'), 'username');
  assert.equal(pin.getAttribute('type'), 'password');
  assert.equal(pin.getAttribute('autocomplete'), 'current-password');
  assert.match(doc.getElementById('fleet-lead').textContent, /save your Fleet ID and PIN/);
  const owner = dom('fleet-admin/index.html');
  const user = owner.querySelector('#owner-login [name="username"]');
  assert.equal(user.getAttribute('autocomplete'), 'username');
  assert.equal(user.getAttribute('value'), 'Jay');
  assert.equal(owner.querySelector('#owner-login [name="pin"]').getAttribute('autocomplete'), 'current-password');

  // The password manager is offered the sign-in after a good sign-in only.
  const stored = [];
  const W = doc.defaultView;
  const saveLogin = (id, password, name) => stored.push({ id, password, name });
  const now = core.parseLocal('2026-10-22T09:05');
  const mock = createMock({ now, nowKey: 'ui-save', fresh: true });
  const fetchImpl = async (url, init = {}) => {
    const result = mock.handle((init.method || 'GET').toUpperCase(), String(url), init.body ? JSON.parse(init.body) : null, init.headers || {});
    return new Response(JSON.stringify(result.body), { status: result.status });
  };
  await bootFleet(doc, { config: { api: '/api', phoneE164: SITE.phone.e164, rules: SITE.booking }, core, now, search: '', fetchImpl, saveLogin });
  const login = doc.getElementById('fleet-login');
  const fire = () => login.dispatchEvent(new W.Event('submit', { bubbles: true, cancelable: true }));
  fid.value = 'demo';
  pin.value = '9999';
  fire();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(stored.length, 0);
  assert.equal(pin.value, '');
  pin.value = '1111';
  fire();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(stored.length, 1);
  assert.deepEqual(stored[0], { id: 'demo', password: '1111', name: 'Demo Fleet' });
  assert.equal(pin.value, '');
  assert.equal(login.hidden, true);
});

test('Jay photos are dimensioned, responsive, private-metadata free and all selected images appear', async () => {
 const {JAY_PHOTOS}=await import('../src/jay-photos.mjs');
 const gallery=readFileSync(join(docs,'work/index.html'),'utf8');
 for(const p of JAY_PHOTOS){
  assert.ok(gallery.includes(p.src),p.id);
  assert.doesNotMatch(p.alt,/stock|fully insured|towing|before|after/i);
  for(const v of p.variants){
   const b=readFileSync(join(docs,'assets/photos/jay',v.file));
   assert.ok(b.length<=150000,v.file);
   assert.equal(b.toString('ascii',0,4),'RIFF');
   for(let off=12;off+8<=b.length;){const type=b.toString('ascii',off,off+4);assert.ok(!['EXIF','XMP ','ICCP'].includes(type),v.file+type);const n=b.readUInt32LE(off+4);off+=8+n+(n%2);}
  }
 }
 for(const file of htmlFiles()){
  const html=readFileSync(file,'utf8');const {document}=parseHTML(html);
  for(const img of document.querySelectorAll('.jay-photo img,.work-mosaic img')){
   assert.ok(img.getAttribute('alt').length>10);assert.doesNotMatch(img.getAttribute('alt'),/Stock/);
   assert.ok(+img.getAttribute('width')>0&&+img.getAttribute('height')>0);
   assert.ok(img.getAttribute('srcset'));assert.ok(img.getAttribute('sizes'));
  }
  assert.ok(Buffer.byteLength(html)<60000,file);
 }
 assert.match(readFileSync(join(docs,'sitemap.xml'),'utf8'),/https:\/\/birdiesfleet.com\/work\//);
 assert.ok(statSync(join(docs,'assets/site.css')).size<60000);
});

test('gallery uses native popovers with direct-link fallback, and marketing-only motion',()=>{
 const {document}=parseHTML(readFileSync(join(docs,'work/index.html'),'utf8'));
 for(const button of document.querySelectorAll('.photo-open')){
  const pop=document.getElementById(button.getAttribute('popovertarget'));assert.ok(pop.hasAttribute('popover'));
  assert.ok(pop.querySelector('[popovertargetaction="hide"]'));
  assert.ok(button.parentElement.querySelector('a.photo-fallback[href*=".webp"]'));
 }
 for(const slug of ['schedule','contact','fleet-login','fleet-admin','reschedule']) assert.doesNotMatch(readFileSync(join(docs,slug,'index.html'),'utf8'),/work-mosaic|wheel-sequence|photo-popover/);
 const css=readFileSync(join(docs,'assets/site.css'),'utf8');assert.match(css,/@supports selector\(:popover-open\)/);assert.match(css,/animation-timeline:view\(\)/);
});

test('all served WebP images have no EXIF or XMP, including retained assets',()=>{for(const f of walk(join(docs,'assets')).filter(f=>f.endsWith('.webp'))){const b=readFileSync(f);for(let i=12;i+8<=b.length;){const type=b.toString('ascii',i,i+4);assert.ok(!['EXIF','XMP '].includes(type),f);const n=b.readUInt32LE(i+4);i+=8+n+(n%2);}}});

test('social preview stays a compact PNG',()=>{assert.ok(statSync(join(docs,'assets/og.png')).size<=200000);});

test('Google Search Console proof file is published', () => {
  assert.equal(readFileSync(join(docs, SITE.googleProof), 'utf8'), `google-site-verification: ${SITE.googleProof}\n`);
});
