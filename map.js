// The split maps: a street map with every address as a dot, a border around
// each new piece, and the original territory borders as dashed lines.
const SplitMap = (() => {
  const $ = id => document.getElementById(id);
  const COL = ['#ff7a1a', '#2f8fd0', '#1f9d6b', '#8a5cd0', '#d23c6b', '#8a6d1f'];
  const REF = 18; // zoom level used for border geometry
  let D = [], borders = [], token = '', map = null, layer = null, labels = [], cur = -1;

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = n => n.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const placed = d => d.pts.filter(p => p[0] != null);

  // Outline around a group of points, pushed outwards a little so dots sit inside it.
  function outline(points) {
    const q = points.map(p => map.project([p[0], p[1]], REF));
    const xs = q.map(p => p.x), ys = q.map(p => p.y);
    const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const pad = Math.max(40, size * 0.035);
    const ring = [];
    for (const p of q) for (let a = 0; a < 12; a++) ring.push([p.x + pad * Math.cos(a * Math.PI / 6), p.y + pad * Math.sin(a * Math.PI / 6)]);
    ring.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = list => { const h = []; for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    return half(ring).concat(half([...ring].reverse())).map(p => map.unproject(p, REF));
  }

  function start() {
    if (map) return;
    map = L.map('map', { preferCanvas: true, zoomSnap: 0.5, maxZoom: 19 });
    if (token) {
      L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/{z}/{x}/{y}@2x?access_token=' + token, {
        tileSize: 512, zoomOffset: -1, maxZoom: 19,
        attribution: '© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    } else {
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    }
    L.polyline(borders, { color: '#fff', weight: 5, opacity: .7, interactive: false }).addTo(map);
    L.polyline(borders, { color: '#0b5d2a', weight: 2, dashArray: '7 5', interactive: false }).addTo(map);
    map.on('zoomend', tidyLabels);
  }

  // Hide territory names that would sit on top of each other.
  function tidyLabels() {
    const kept = [];
    for (const l of labels) {
      const p = map.latLngToLayerPoint(l.at), w = l.name.length * 3.6 + 6;
      const box = [p.x - w, p.y - 9, p.x + w, p.y + 9];
      const clash = kept.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]));
      if (!clash) kept.push(box);
      if (l.m._icon) l.m._icon.style.display = clash ? 'none' : '';
    }
  }

  function reset() { if (layer) layer.remove(); layer = L.layerGroup().addTo(map); labels = []; }

  function list() {
    const q = $('sq').value.trim().toLowerCase();
    $('slist').innerHTML = D.map((d, i) => d.t.toLowerCase().includes(q)
      ? `<button data-i="${i}" aria-current="${i === cur}">${esc(d.t)}<span>${d.p.map(p => p.c).join(' / ')}</span></button>` : '').join('');
    const on = $('slist').querySelector('[aria-current=true]');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }

  function overview() {
    cur = -1; reset();
    $('tn').textContent = 'All split territories';
    $('ts').textContent = `${D.length} territories into ${D.reduce((s, d) => s + d.p.length, 0)} pieces`;
    $('warn').innerHTML = $('pieces').innerHTML = '';
    $('note').textContent = 'Click a territory on the map or in the list to see its split. The green dashed lines are the original borders.';
    D.forEach((d, i) => {
      const pts = placed(d), c = COL[i % COL.length], ring = outline(pts);
      L.polygon(ring, { color: c, weight: 2, fillOpacity: .15 }).on('click', () => show(i)).addTo(layer);
      for (const p of pts) L.circleMarker([p[0], p[1]], { radius: 3, color: '#fff', weight: .8, fillColor: c, fillOpacity: 1, interactive: false }).addTo(layer);
      const at = L.latLngBounds(ring).getCenter();
      const m = L.marker(at, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'lbl', html: esc(d.t) }) }).addTo(layer);
      labels.push({ name: d.t, at, m, n: d.n });
    });
    labels.sort((a, b) => b.n - a.n);
    map.fitBounds(L.latLngBounds(D.flatMap(d => placed(d).map(p => [p[0], p[1]]))), { padding: [16, 16], animate: false });
    tidyLabels(); list();
  }

  function show(i) {
    cur = (i + D.length) % D.length; reset();
    const d = D[cur], pts = placed(d), miss = d.pts.length - pts.length;
    $('tn').textContent = d.t;
    $('ts').textContent = `${d.n} addresses into ${d.p.length} pieces: ${d.p.map(p => p.c).join(' / ')}`;
    $('warn').innerHTML = miss ? `<div class="warn">${miss} address${miss > 1 ? 'es have' : ' has'} no map location, so ${miss > 1 ? 'they were' : 'it was'} put with the piece that has the same street.</div>` : '';
    $('note').textContent = 'Each dot is an address and each colored border is one new piece. Tap a dot to see the address. The green dashed lines are the original borders.';
    d.p.forEach((_, k) => { const g = pts.filter(p => p[2] === k); if (g.length) L.polygon(outline(g), { color: COL[k % COL.length], weight: 3, fillOpacity: .15, interactive: false }).addTo(layer); });
    for (const p of pts) L.circleMarker([p[0], p[1]], { radius: 7, color: '#fff', weight: 2, fillColor: COL[p[2] % COL.length], fillOpacity: 1 })
      .bindPopup(() => { // several units can share one spot, so list them all
        const same = pts.filter(o => o[0] === p[0] && o[1] === p[1]);
        return same.slice(0, 12).map(o => esc(`${o[3]} ${o[4]} ${o[5]}`.trim())).join('<br>') + (same.length > 12 ? `<br>and ${same.length - 12} more` : '') + `<br><b>${esc(d.t)}-${p[2] + 1}</b>`; }).addTo(layer);
    $('pieces').innerHTML = d.p.map((p, k) => {
      const g = pts.filter(x => x[2] === k), mid = n => (g.reduce((s, x) => s + x[n], 0) / g.length).toFixed(5);
      return `<div class="pc" style="--c:${COL[k % COL.length]}"><b>${esc(d.t)}-${k + 1}</b><div class="n">${p.c} <small>addresses</small></div><ul>${p.s.map(s => `<li>${esc(s)}</li>`).join('')}</ul>${g.length ? `<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${mid(0)},${mid(1)}">Open area in Google Maps</a>` : ''}</div>`; }).join('');
    map.fitBounds(L.latLngBounds(pts.map(p => [p[0], p[1]])), { padding: [40, 40], maxZoom: 18, animate: false });
    list();
  }

  function open(name) {
    $('ov').classList.add('open');
    start(); map.invalidateSize();
    const i = name ? D.findIndex(d => slug(d.t) === slug(name)) : -1;
    if (i >= 0) show(i); else overview();
  }

  $('slist').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(+b.dataset.i); });
  $('sq').addEventListener('input', list);
  $('all').onclick = overview;
  $('prev').onclick = () => show(cur < 0 ? D.length - 1 : cur - 1);
  $('next').onclick = () => show(cur < 0 ? 0 : cur + 1);

  return { open, slug, load(splits, lines, tk) { D = splits; borders = lines; token = tk || ''; } };
})();
