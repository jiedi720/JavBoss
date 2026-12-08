// avbase fetch helper — reads an actress profile from avbase.net via a locally
// running Chromium/Brave debugging endpoint. The site sits behind Cloudflare;
// a real browser clears the challenge, plain HTTP clients get 403/connection reset.
//
// Usage: node fetch.mjs "<actress name>" [cdpEndpoint]
// Output: JSON on stdout, diagnostics on stderr.
const name = process.argv[2] || '';
const cdpBase = (process.argv[3] || process.env.AVBASE_CDP || 'http://127.0.0.1:9222').replace(/\/+$/, '');
if (!name) {
  console.error('avbase: missing name');
  process.exit(2);
}

const timeoutMs = 45000;
const started = Date.now();

const ver = await (await fetch(`${cdpBase}/json/version`)).json();
const bws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r, j) => { bws.onopen = r; bws.onerror = j; });
let id = 0;
let sessionId = null;
const pending = new Map();
bws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const raw = (method, params = {}, sid) => new Promise((r) => {
  const i = ++id;
  pending.set(i, r);
  bws.send(JSON.stringify({ id: i, method, params, ...(sid ? { sessionId: sid } : {}) }));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (x) => (await raw('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }, sessionId)).result?.result?.value;

const created = await raw('Target.createTarget', { url: 'about:blank', background: true, newWindow: false });
const targetId = created.result?.targetId;
const attached = await raw('Target.attachToTarget', { targetId, flatten: true });
sessionId = attached.result?.sessionId;
const cmd = (m, p = {}) => raw(m, p, sessionId);

let out = { name, profile: null };
try {
  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Page.setWebLifecycleState', { state: 'active' });
  await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });

  const url = `https://www.avbase.net/talents/${encodeURIComponent(name)}`;
  await cmd('Page.navigate', { url });

  // Wait until the profile field labels render, or Cloudflare shows a challenge.
  let ready = false;
  let blocked = false;
  for (let i = 0; i < 40; i += 1) {
    await wait(1000);
    const state = await ev(`(() => {
      const labels = [...document.querySelectorAll('span.min-w-16')].map((s) => (s.textContent || '').trim());
      return {
        title: document.title || '',
        hasField: labels.some((t) => /生年月日|身長|サイズ|出身地/.test(t)),
        hasHeading: !!document.querySelector('h1'),
      };
    })()`) || {};
    if (state.hasField) { ready = true; break; }
    if (/just a moment|请稍候|attention required|checking your browser/i.test(state.title || '')) { blocked = true; break; }
    if (Date.now() - started > timeoutMs) break;
  }

  out.title = await ev(`document.title || ''`) || '';
  if (blocked) {
    out.error = 'cloudflare_blocked';
  } else if (!ready) {
    const heading = await ev(`(document.querySelector('h1')?.textContent || '').trim()`);
    out.error = heading ? 'not_found' : 'cloudflare_blocked';
    out.message = heading;
  } else {
    out.profile = await ev(`(() => {
      const norm = (s) => (s || '').replace(/\\u00a0/g, ' ').replace(/[ \\t]+/g, ' ').trim();
      const fields = {};
      [...document.querySelectorAll('span.min-w-16')].forEach((labelEl) => {
        const label = norm(labelEl.textContent);
        const valueEl = labelEl.nextElementSibling;
        if (label && valueEl) fields[label] = norm(valueEl.textContent);
      });
      const heading = document.querySelector('h1');
      return {
        japanese_name: norm(heading ? heading.textContent : ''),
        birth_date: fields['生年月日'] || '',
        height: fields['身長'] || '',
        size: fields['サイズ'] || '',
        birthplace: fields['出身地'] || '',
        profile_url: location.href,
      };
    })()`) || null;
    if (!out.profile || (!out.profile.birth_date && !out.profile.height && !out.profile.size)) {
      out.error = 'not_found';
    }
  }
} catch (e) {
  out.error = 'fetch_failed';
  out.message = String(e);
} finally {
  try { await raw('Target.closeTarget', { targetId }); } catch (_) {}
  bws.close();
}
console.log(JSON.stringify(out));
