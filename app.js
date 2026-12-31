// Territory tracker. Everything is loaded from and saved to the database,
// and every request carries the person's own link key.
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  let key = '', me = null, members = [], T = [], byId = {}, pieces = {}, S = { rev: 0, assign: {}, done: {} };
  let base = S; const waiting = new Set(); // what the database last said, and taps still being saved
  let filterBy = 'all', town = '', saving = 0, version = 0;

  const store = {
    get() { try { return localStorage.getItem('tracker_key') || ''; } catch { return ''; } },
    set(v) { try { v ? localStorage.setItem('tracker_key', v) : localStorage.removeItem('tracker_key'); } catch {} },
  };
  const keyFrom = text => (String(text).match(/(?:#k=|^\s*)([0-9a-f]{64})\s*$/) || [])[1] || '';
  const linkFor = k => location.origin + location.pathname + '#k=' + k;
  const color = name => (members.find(m => m.name === name) || {}).color || 'var(--mute)';

  async function call(fn, args) {
    const r = await fetch(`${CONFIG.url}/rest/v1/rpc/${fn}`, {
      method: 'POST', headers: { apikey: CONFIG.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: key, ...args }) });
    const body = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error((body && body.message) || 'HTTP ' + r.status), { detail: body && body.details, status: r.status });
    return body;
  }
  const unpack = b64 => new Response(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).json();

  function toast(text) { const e = $('toast'); e.textContent = text; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 3600); }
  function live(text, bad) { $('live').textContent = text; $('live').classList.toggle('bad', !!bad); }
  const day = ms => { const d = new Date(ms), y = d.getFullYear() !== new Date().getFullYear(); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(y && { year: 'numeric' }) }); };

  function gate(text) { $('app').hidden = true; $('gate').hidden = false; if (text) $('gmsg').textContent = text; }

  function build() {
    const towns = [...new Set(T.map(t => t.t))];
    $('towns').innerHTML = ['', ...towns].map(x => `<button class="chip" data-t="${esc(x)}" aria-pressed="${!x}">${esc(x || 'All towns')}</button>`).join('');
    const options = '<option value="">Not assigned</option>' + members.map(m => `<option>${esc(m.name)}</option>`).join('');
    $('list').innerHTML = towns.map(x => `<section class="town" data-town="${esc(x)}"><div class="th"><h2>${esc(x)}</h2><span class="tp"></span><span class="mini"><i></i></span></div><div class="grid">${T.filter(t => t.t === x).map(t => {
      const sp = pieces[SplitMap.slug(t.n)];
      return `<div class="cell" data-id="${esc(t.i)}"><div class="t"><button class="box" data-mark aria-pressed="false" aria-label="Mark ${esc(t.n)} done">${CHECK}</button><button class="inf" ${sp ? 'data-split' : 'data-mark'}><span class="nm${sp ? ' lk' : ''}">${esc(t.n)}</span><span class="meta">${t.c} address${t.c === 1 ? '' : 'es'}${sp ? ' · split ' + sp.join(' / ') : ''}</span><span class="by"></span></button>${t.b ? '<span class="tag">Building</span>' : ''}</div><div class="arow"><span class="ab"></span><select class="as" aria-label="Assign ${esc(t.n)}">${options}</select></div></div>`; }).join('')}</div></section>`).join('');
    for (const c of document.querySelectorAll('.cell')) byId[c.dataset.id].cell = c;
  }

  function paint() {
    let done = 0, addr = 0, bDone = 0, bAll = 0;
    for (const t of T) {
      const d = S.done[t.i], to = S.assign[t.i], c = t.cell, card = c.firstElementChild;
      card.classList.toggle('on', !!d);
      d ? card.style.setProperty('--done', color(d[0])) : card.style.removeProperty('--done');
      card.querySelector('.box').setAttribute('aria-pressed', !!d);
      card.querySelector('.by').textContent = d ? `Done by ${d[0]} · ${day(d[1])}` : '';
      c.classList.toggle('has', !!to);
      c.style.setProperty('--ac', to ? color(to) : 'transparent');
      c.querySelector('.ab').textContent = to ? 'Assigned to ' + to : '';
      const sel = c.querySelector('.as'); if (document.activeElement !== sel) sel.value = to || '';
      if (t.b) bAll++;
      if (d) { done++; addr += t.c; if (t.b) bDone++; }
    }
    const pct = T.length ? done / T.length * 100 : 0;
    $('pct').textContent = (pct > 0 && pct < 1 ? '<1' : Math.floor(pct)) + '%'; $('barAll').style.width = pct + '%';
    $('ofall').textContent = `${done} of ${T.length} territories done`;
    $('sLeft').textContent = T.length - done; $('sAddr').textContent = addr.toLocaleString(); $('sBld').textContent = `${bDone}/${bAll}`;
    const count = (o, name, pick) => Object.values(o).filter(v => pick(v) === name).length;
    $('team').innerHTML = members.map(m => `<span><i style="background:${esc(m.color)}"></i>${esc(m.name)}: ${count(S.done, m.name, v => v[0])} done, ${count(S.assign, m.name, v => v)} assigned</span>`).join('');
    for (const s of document.querySelectorAll('.town')) {
      const ts = T.filter(t => t.t === s.dataset.town), n = ts.filter(t => S.done[t.i]).length;
      s.querySelector('.tp').textContent = `${n} of ${ts.length} done`; s.querySelector('.mini i').style.width = n / ts.length * 100 + '%';
    }
    filter();
  }

  function filter() {
    const q = $('q').value.trim().toLowerCase().replace(/\s+/g, ''); let any = false;
    for (const s of document.querySelectorAll('.town')) {
      let shown = false;
      for (const c of s.querySelectorAll('.cell')) {
        const t = byId[c.dataset.id], d = S.done[t.i], to = S.assign[t.i];
        const ok = (!town || t.t === town) && (!q || (t.n + ' ' + t.t).toLowerCase().replace(/\s+/g, '').includes(q)) &&
          ({ all: true, todo: !d, done: !!d, bld: t.b, mine: to === me.name, un: !to })[filterBy];
        c.hidden = !ok; shown = shown || ok;
      }
      s.hidden = !shown; any = any || shown;
    }
    $('none').hidden = any;
  }

  const PROBLEM = {
    not_yours: e => `${e.detail || 'Someone else'} marked this one. Only ${e.detail || 'they'} can unmark it.`,
    overseer_only: () => 'Only the territory overseer can assign territories.',
    bad_link: () => 'Your link was replaced. Ask the territory overseer for your new one.',
  };
  // What people see is always the database's answer plus their own taps that are still saving,
  // so a tap that fails can never leave a checkmark behind.
  function compose() { S = { rev: base.rev, assign: { ...base.assign }, done: { ...base.done } }; for (const change of waiting) change(S); }
  const failed = e => PROBLEM[e.message] ? PROBLEM[e.message](e) : e.status
    ? 'That did not save. The problem is with the site, not your phone or connection. Please tell the territory overseer.'
    : 'That did not save. Check your connection and try again.';
  async function save(fn, args, cell, change) {
    waiting.add(change); compose(); paint();
    cell.firstElementChild.classList.add('busy'); saving++; version++;
    let error = null;
    try { const s = await call(fn, args); if (s.rev >= base.rev) base = s; live('Saved. Everyone sees the same list.'); }
    catch (e) { error = e; }
    waiting.delete(change); saving--; cell.firstElementChild.classList.remove('busy');
    if (!me) return;
    if (error && error.message === 'bad_link') return forget(PROBLEM.bad_link());
    if (error) { base = { ...base, rev: 0 }; toast(failed(error)); } // ask for the full list again
    compose(); paint(); if (error) refresh();
  }

  function forget(text) { store.set(''); key = ''; me = null; for (const o of document.querySelectorAll('.ov')) o.classList.remove('open'); gate(text); }

  async function refresh() {
    if (!me || saving || document.hidden) return;
    const v = version;
    try {
      const s = await call('tracker_state', { p_rev: base.rev });
      if (v !== version || saving) return; // something was saved while this was on its way
      if (s) { base = s; compose(); paint(); }
      live('Live. Everyone sees the same list.');
    } catch (e) { if (e.message === 'bad_link') forget(PROBLEM.bad_link()); else live('Offline. Your last view is shown and new changes will not save until you reconnect.', true); }
  }

  async function open() {
    if (!key) return gate();
    try {
      const d = await call('tracker_load', {});
      const [splits, lines] = await Promise.all([unpack(d.files.splits), unpack(d.files.borders)]);
      members = d.members; me = members.find(m => m.name === d.me); T = d.territories; base = d.state; compose();
      byId = Object.fromEntries(T.map(t => [t.i, t])); pieces = Object.fromEntries(splits.map(x => [SplitMap.slug(x.t), x.p.map(p => p.c)]));
      SplitMap.load(splits, lines, d.files.mapbox);
    } catch (e) {
      if (e.message === 'bad_link') return forget('This link does not work anymore. Ask the territory overseer for your new one.');
      return gate('The tracker could not load. Check your connection, then reload this page.');
    }
    store.set(key);
    const boss = me.role === 'overseer';
    document.body.classList.toggle('ovs', boss); $('links').hidden = $('fUn').hidden = !boss;
    $('meAv').textContent = me.name[0]; $('meAv').style.background = me.color;
    $('meName').textContent = me.name; $('meRole').textContent = boss ? 'Territory overseer' : 'Assistant';
    build(); $('gate').hidden = true; $('app').hidden = false; paint(); live('Live. Everyone sees the same list.');
  }

  $('list').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const cell = b.closest('.cell'), t = byId[cell.dataset.id];
    if (b.dataset.split !== undefined) return SplitMap.open(t.n);
    if (cell.firstElementChild.classList.contains('busy')) return;
    const d = S.done[t.i];
    if (d && d[0] !== me.name) return toast(PROBLEM.not_yours({ detail: d[0] }));
    save('tracker_mark', { p_id: t.i, p_done: !d }, cell, s => { d ? delete s.done[t.i] : s.done[t.i] = [me.name, Date.now()]; });
  });
  $('list').addEventListener('change', e => {
    const sel = e.target.closest('.as'); if (!sel) return;
    const cell = sel.closest('.cell'), id = cell.dataset.id, to = sel.value; sel.blur();
    save('tracker_assign', { p_id: id, p_to: to }, cell, s => { to ? s.assign[id] = to : delete s.assign[id]; });
  });
  const press = (box, b, attr) => { for (const c of box.querySelectorAll(`[${attr}]`)) c.setAttribute('aria-pressed', c === b); };
  $('flt').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; filterBy = b.dataset.f; press($('flt'), b, 'data-f'); filter(); });
  $('towns').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; town = b.dataset.t; press($('towns'), b, 'data-t'); filter(); });
  $('q').addEventListener('input', filter);
  $('mapAll').onclick = () => SplitMap.open();
  $('out').onclick = () => { store.set(''); location.reload(); };

  $('links').onclick = () => {
    $('llist').innerHTML = members.map(m => `<div class="lrow" data-name="${esc(m.name)}"><span class="av" style="background:${esc(m.color)}">${esc(m.name[0])}</span><b>${esc(m.name)}</b><button class="btn">Make new link</button></div>`).join('');
    $('lk').classList.add('open');
  };
  $('llist').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const row = b.closest('.lrow'), name = row.dataset.name, field = row.querySelector('input');
    if (field) { field.select(); try { await navigator.clipboard.writeText(field.value); toast(`${name}'s link is copied.`); } catch { toast('Select the link and copy it.'); } return; }
    if (b.dataset.sure === undefined) { b.dataset.sure = ''; b.textContent = 'Replace old link?'; return; }
    b.disabled = true;
    try {
      const k = await call('tracker_new_link', { p_name: name });
      if (name === me.name) { key = k; store.set(k); }
      const i = document.createElement('input'); i.readOnly = true; i.value = linkFor(k); i.setAttribute('aria-label', `${name}'s link`); row.append(i); b.textContent = 'Copy link';
    } catch { toast('Could not make a new link. Try again.'); b.textContent = 'Make new link'; delete b.dataset.sure; }
    b.disabled = false;
  });

  for (const o of document.querySelectorAll('.ov')) o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-close]')) o.classList.remove('open'); });
  addEventListener('keydown', e => { if (e.key === 'Escape') for (const o of document.querySelectorAll('.ov')) o.classList.remove('open'); });
  $('gform').addEventListener('submit', e => { e.preventDefault(); key = keyFrom($('glink').value); $('glink').value = ''; key ? open() : gate('That does not look like a personal link. Paste the whole link you were sent.'); });

  function fromAddress() { const k = keyFrom(location.hash); if (location.hash) history.replaceState(null, '', location.pathname + location.search); return k; }
  addEventListener('hashchange', () => { const k = fromAddress(); if (k) { key = k; open(); } });
  addEventListener('visibilitychange', refresh); addEventListener('online', refresh); setInterval(refresh, 10000);
  key = fromAddress() || store.get(); open();
})();
