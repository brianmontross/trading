// Dashboard for both apps. /api/meta says which app is serving it, and the
// tabs adapt: the Global Network manages MLS connections, for-sale-by-owner
// homes, plans and Pro accounts; AgentMatch Pro manages the account's agents
// and its link to the network.

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v, c = 'USD') => (v == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: c || 'USD', maximumFractionDigits: 0 }).format(v));
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
const badge = (m) => `<span class="badge s${m.stars}">${m.score} · ${esc(m.label)} ${stars(m.stars)}</span>`;
const fsboTag = '<span class="pill" style="background:#ffedd5;color:#c2410c">For sale by owner</span>';
const sqft = (sqm) => (sqm == null ? '—' : `${Math.round(sqm * 10.7639).toLocaleString()} sq ft / ${Math.round(sqm)} m²`);

let META = { app: 'global' };
const EMAIL_KINDS = {
  buyer_agent: "Buyer's agent (free)", buyer_agent_pro: "Buyer's agent (Pro)",
  listing_agent: 'Listing agent (Pro)', fsbo_buyer_agent: "Buyer's agent – FSBO (Pro)",
};

function token() { try { return localStorage.getItem('adminToken') || ''; } catch { return ''; } }

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(token() ? { authorization: `Bearer ${token()}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401 && !path.includes('/federation/')) {
    const t = prompt('Admin token');
    if (t) { try { localStorage.setItem('adminToken', t); } catch { /* ignore */ } return api(path, opts); }
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

function modal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').showModal();
}

function formData(form) {
  const o = {};
  for (const [k, v] of new FormData(form)) if (v !== '') o[k] = v;
  for (const cb of form.querySelectorAll('input[type=checkbox]')) o[cb.name] = cb.checked;
  return o;
}

function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try { await fn(formData(form)); } catch (err) { toast(err.message); } finally { btn.disabled = false; }
  });
}

// ---------- shared tables ----------
function matchesTable(rows) {
  if (!rows.length) return '<p class="muted">No matches yet.</p>';
  return `<table><tr><th>Score</th><th>Home</th><th>Price</th><th>Buyer's agent</th><th>Listing agent / seller</th><th>Found</th></tr>
    ${rows.map((m) => `<tr class="click" data-match="${m.id}">
      <td>${badge(m)}</td>
      <td>${esc(m.address)}<div class="muted">${esc(m.city)}, ${esc(m.country)}</div></td>
      <td>${money(m.price, m.currency)}</td>
      <td>${esc(m.buyerAgentName)}<div class="muted">${esc(m.buyerSource)} · “${esc(m.searchName || '')}”</div></td>
      <td>${m.kind === 'fsbo' ? `${fsboTag}<div>${esc(m.sellerName)}</div>` : `${esc(m.listingAgentName)}<div class="muted">${esc(m.listingSource)}</div>`}</td>
      <td class="muted">${when(m.createdAt)}</td></tr>`).join('')}</table>`;
}

function bindMatchClicks(root, base = '/api/matches') {
  root.querySelectorAll('[data-match]').forEach((tr) => tr.addEventListener('click', () => showMatch(tr.dataset.match, base)));
}

function valuationBox(v, l) {
  if (!v) return '<div class="contact"><div class="muted">Estimated value</div>Not enough comparable homes nearby</div>';
  const diff = v.vsAsking == null ? '' : `Asking is ${(Math.abs(v.vsAsking) * 100).toFixed(1)}% ${v.vsAsking >= 0 ? 'above' : 'below'} the estimate`;
  return `<div class="contact" style="background:#f0fdf4;border-color:#bbf7d0"><div class="muted">Estimated value</div>
    <b style="font-size:18px">${money(v.estimate, v.currency)}</b>
    <div>${money(v.low, v.currency)} – ${money(v.high, v.currency)} · ${esc(v.confidence)} confidence · ${v.comps} comparables</div>
    <div class="muted">${esc(diff)}</div></div>`;
}

function sellerBox(seller) {
  if (!seller) return '';
  return `<div class="contact" style="background:#fff7ed;border-color:#fed7aa"><div class="muted">Seller (for sale by owner)</div><b>${esc(seller.name)}</b>
    <div>${seller.email ? `<a href="mailto:${esc(seller.email)}">${esc(seller.email)}</a>` : ''}</div><div>${esc(seller.phone || '')}</div>
    <div class="muted">Agreed to be contacted by buyer's agents</div></div>`;
}

function contact(title, a) {
  if (!a) return '';
  return `<div class="contact"><div class="muted">${esc(title)}</div><b>${esc(a.name)}</b>
    <div>${esc(a.officeName || '')}</div>
    <div>${a.email ? `<a href="mailto:${esc(a.email)}">${esc(a.email)}</a>` : '<span class="muted">no email</span>'}</div>
    <div>${esc(a.phone || '')}</div><div class="muted">${esc(a.sourceName)}${a.country ? ` · ${esc(a.country)}` : ''}</div></div>`;
}

async function showMatch(id, base = '/api/matches') {
  const m = await api(`${base}/${id}`);
  const l = m.listing;
  modal(`<h2>${badge(m)} &nbsp;${esc(l.address)}, ${esc(l.city)}</h2>
    <p class="muted">${l.kind === 'fsbo' ? fsboTag : ''} ${money(l.price, l.currency)} · ${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba · ${sqft(l.areaSqm)} · ${esc(l.propertySubType || l.propertyType || '')} · ${esc(l.sourceName)}</p>
    <p>Buyer search: <b>“${esc(m.search.name || '')}”</b></p>
    <table><tr><th>Result</th><th>Criterion</th><th>Buyer wants</th><th>This home</th></tr>
    ${m.criteria.map((r) => `<tr><td class="st-${r.status}">${{ match: '✔ Matched', partial: '◐ Partial', unknown: '? Not listed', miss: "✘ Didn't match" }[r.status]}</td>
      <td>${esc(r.label)}</td><td>${esc(r.wanted)}</td><td>${esc(r.actual)}${r.note ? `<div class="muted">${esc(r.note)}</div>` : ''}</td></tr>`).join('')}
    </table>
    ${m.bonus?.length ? `<p class="ok">Bonus: ${esc(m.bonus.join(', '))}</p>` : ''}
    <div class="two" style="margin-top:12px">${contact("Buyer's agent", m.buyerAgent)}${l.kind === 'fsbo' ? sellerBox(l.seller) : contact('Listing agent', m.listingAgent)}</div>
    <div style="margin-top:12px">${valuationBox(m.valuation, l)}</div>
    <p class="muted">Emailed: ${when(m.notifiedAt)}</p>`);
}

async function showAgent(id) {
  const d = await api(`/api/agents/${id}`);
  const a = d.agent;
  modal(`<h2>${esc(a.name)}</h2>
    <div class="two">${contact('Agent', a)}<div>
      <p>Plan: ${d.entitled ? '<span class="ok">AgentMatch Pro</span>' : '<span class="muted">Free (potential-match emails only)</span>'}</p>
      <p>Match emails: ${a.optedOut ? '<span class="err">Unsubscribed</span>' : '<span class="ok">On</span>'}</p>
      ${META.app === 'pro' ? `<p>Roster: ${a.inRoster ? 'On company roster' : 'Not on roster'}</p>` : ''}</div></div>
    <h2 style="margin-top:16px">Buyer searches (${d.searches.length})</h2>
    ${d.searches.map((s) => `<div>“${esc(s.name)}” <span class="muted">min score ${s.minScore}</span></div>`).join('') || '<p class="muted">None</p>'}
    <h2 style="margin-top:16px">Listings (${d.listings.length})</h2>
    ${d.listings.map((l) => `<div>${esc(l.address)}, ${esc(l.city)} – ${money(l.price, l.currency)} <span class="muted">${esc(l.status)}</span></div>`).join('') || '<p class="muted">None</p>'}
    <h2 style="margin-top:16px">Matches (${d.matches.length})</h2><div id="agent-matches">${matchesTable(d.matches)}</div>`);
  bindMatchClicks($('#agent-matches'));
}

// ---------- views ----------
const views = {
  async dashboard(el) {
    const [s, recent] = await Promise.all([api('/api/stats'), api('/api/matches?limit=15')]);
    const cards = META.app === 'global'
      ? [['MLS connections', s.sources], ['Agents', s.agents], ['Active listings', s.activeListings], ['Buyer searches', s.searches],
        ['Matches', s.matches], ['Across MLSs', s.crossMlsMatches], ['Across borders', s.crossBorderMatches],
        ['For sale by owner', s.fsboListings], ['FSBO matches', s.fsboMatches], ['Emails sent', s.emailsSent]]
      : [['Our agents', s.rosterAgents], ['Active listings', s.activeListings], ['Buyer searches', s.searches],
        ['Internal matches', s.matches], ['Last 24h', s.matches24h], ['Emails sent', s.emailsSent]];
    el.innerHTML = `<h1>${META.app === 'global' ? 'Worldwide match network' : esc(META.company?.name || 'Your AgentMatch Pro account')}</h1>
      <p class="sub">${META.app === 'global'
        ? "Buyer searches from every connected MLS are matched against every listing and for-sale-by-owner home. Every buyer's agent gets a free potential-match email with the listing agent's details; AgentMatch Pro agents also get the full breakdown, home values, FSBO matches and listing-side emails."
        : "Your agents get the AgentMatch Pro emails on the network (see Network matches). Company accounts also match their own agents with each other here."}</p>
      <div class="cards">${cards.map(([l, n]) => `<div class="card"><div class="n">${(n ?? 0).toLocaleString()}</div><div class="l">${l}</div></div>`).join('')}</div>
      <div class="panel"><h2>Latest matches</h2>${matchesTable(recent)}</div>`;
    bindMatchClicks(el);
  },

  async sources(el) {
    const sources = await api('/api/sources');
    const pro = META.app === 'pro';
    el.innerHTML = `<h1>${pro ? 'MLS link' : 'MLS connections'}</h1>
      <p class="sub">${pro
        ? 'Link the MLS your company belongs to. Enter your office ID(s) to pull all your agents automatically, or add agents one by one under “Our agents”.'
        : 'Connect each MLS through its RESO Web API. Agents, listings and saved buyer searches are pulled on a schedule and instantly via webhook.'}</p>
      <div class="panel"><table><tr><th>MLS</th><th>Country</th><th>Endpoint</th>${pro ? '<th>Office IDs</th>' : ''}<th>Last sync</th><th></th></tr>
      ${sources.map((s) => `<tr><td><b>${esc(s.name)}</b><div class="muted">${esc(s.kind)}</div></td><td>${esc(s.country || '')} ${esc(s.currency)}</td>
        <td class="muted">${esc(s.config.baseUrl || '—')}${s.kind === 'reso' ? `<div>Webhook: <code>${location.origin}/api/sources/${s.id}/webhook</code></div>` : ''}</td>
        ${pro ? `<td>${esc((s.config.officeKeys || []).join(', '))}</td>` : ''}
        <td>${when(s.lastSyncAt)}${s.lastError ? `<div class="err">${esc(s.lastError)}</div>` : ''}</td>
        <td>${s.kind === 'reso' ? `<button class="btn small" data-sync="${s.id}">Sync now</button>` : ''}</td></tr>`).join('')}
      </table></div>
      <div class="panel"><h2>${pro ? 'Link an MLS' : 'Connect an MLS'}</h2>
      <form class="grid" id="f">
        <label>Name<input name="name" required placeholder="e.g. OneKey MLS"></label>
        <label>Country (ISO)<input name="country" required maxlength="2" placeholder="US"></label>
        <label>Currency<input name="currency" placeholder="USD"></label>
        <label>Area unit<select name="areaUnit"><option value="sqft">sq ft</option><option value="sqm">m²</option></select></label>
        <label class="full">RESO Web API URL<input name="baseUrl" required placeholder="https://api.yourmls.com/odata"></label>
        <label>Bearer token<input name="token" type="password"></label>
        <label>…or OAuth token URL<input name="tokenUrl"></label>
        <label>Client ID<input name="clientId"></label>
        <label>Client secret<input name="clientSecret" type="password"></label>
        <label>Webhook secret<input name="webhookSecret" type="password"></label>
        ${pro ? '<label>Your office ID(s)<input name="officeKeys" placeholder="OFF123, OFF456"></label>' : ''}
        <div class="full"><button class="btn" type="submit">Connect</button></div>
      </form></div>`;
    el.querySelectorAll('[data-sync]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const r = await api(`/api/sources/${b.dataset.sync}/sync`, { method: 'POST' }); toast(`Synced: ${r.agents} agents, ${r.listings} listings, ${r.searches} searches, ${r.matches} matches`); route(); } catch (e) { toast(e.message); b.disabled = false; }
    }));
    onSubmit($('#f', el), async (d) => { await api('/api/sources', { method: 'POST', body: d }); toast('Connected. Click “Sync now” to pull data.'); route(); });
  },

  async agents(el) {
    const pro = META.app === 'pro';
    const sources = pro ? (await api('/api/sources')).filter((s) => s.kind === 'reso') : [];
    el.innerHTML = `<h1>${pro ? 'Our agents' : 'Agents'}</h1>
      <p class="sub">${pro ? 'Agents on this account get the Pro emails on the network. For companies, they are also matched with each other privately.' : 'Every agent registered with a connected MLS (plus agents on AgentMatch Pro accounts).'}</p>
      ${pro ? `<div class="panel"><h2>Find agents on your MLS</h2>
        <div class="row"><select id="dir-src">${sources.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
        <input id="dir-q" class="grow" placeholder="Name, email, office or MLS ID"><button class="btn" id="dir-go">Search MLS</button></div>
        <div id="dir-out" style="margin-top:10px"></div></div>
        <div class="panel"><h2>Add an agent manually</h2><form class="grid" id="f-manual">
          <label>First name<input name="firstName" required></label><label>Last name<input name="lastName" required></label>
          <label>Email<input name="email" type="email" required></label><label>Phone<input name="phone"></label>
          <label>Country<input name="country" maxlength="2" placeholder="US"></label>
          <div class="full"><button class="btn" type="submit">Add to roster</button></div></form></div>` : ''}
      <div class="panel"><div class="row" style="margin-bottom:10px"><input id="q" class="grow" placeholder="Search agents"><button class="btn ghost" id="go">Search</button></div>
      <div id="list"></div></div>`;
    const load = async () => {
      const rows = await api(`/api/agents?limit=200&q=${encodeURIComponent($('#q', el).value)}${pro ? '&roster=1' : ''}`);
      $('#list', el).innerHTML = `<table><tr><th>Agent</th><th>Office</th><th>Contact</th><th>MLS</th><th></th></tr>
        ${rows.map((a) => `<tr class="click" data-agent="${a.id}"><td><b>${esc(a.name)}</b></td><td>${esc(a.officeName || '')}</td>
          <td>${esc(a.email || '')}<div class="muted">${esc(a.phone || '')}</div></td><td class="muted">${esc(a.sourceName)}</td>
          <td>${pro ? `<button class="btn small ghost" data-remove="${a.id}">Remove</button>` : a.optedOut ? '<span class="err">unsubscribed</span>' : ''}</td></tr>`).join('')}</table>`;
      el.querySelectorAll('[data-agent]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.dataset.remove) showAgent(tr.dataset.agent); }));
      el.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => { await api(`/api/roster/${b.dataset.remove}`, { method: 'DELETE' }); load(); }));
    };
    $('#go', el).addEventListener('click', load);
    $('#q', el).addEventListener('keydown', (e) => e.key === 'Enter' && load());
    if (pro) {
      $('#dir-go', el).addEventListener('click', async () => {
        try {
          const srcId = $('#dir-src', el).value;
          const rows = await api(`/api/sources/${srcId}/directory?q=${encodeURIComponent($('#dir-q', el).value)}`);
          $('#dir-out', el).innerHTML = rows.length ? `<table>${rows.map((m, i) => `<tr><td><b>${esc(m.firstName)} ${esc(m.lastName)}</b></td><td>${esc(m.officeName || '')}</td><td>${esc(m.email || '')}</td>
            <td>${m.inRoster ? '<span class="ok">On roster</span>' : `<button class="btn small" data-add="${i}">Add</button>`}</td></tr>`).join('')}</table>` : '<p class="muted">No agents found.</p>';
          $('#dir-out', el).querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', async () => {
            await api('/api/roster', { method: 'POST', body: { sourceId: srcId, member: rows[b.dataset.add] } });
            b.replaceWith(Object.assign(document.createElement('span'), { className: 'ok', textContent: 'Added' }));
            load();
          }));
        } catch (e) { toast(e.message); }
      });
      onSubmit($('#f-manual', el), async (d) => { await api('/api/roster', { method: 'POST', body: d }); toast('Agent added'); load(); });
    }
    load();
  },

  async searches(el) {
    const agents = await api(`/api/agents?limit=500${META.app === 'pro' ? '&roster=1' : ''}`);
    el.innerHTML = `<h1>Buyer searches</h1><p class="sub">Pulled from each MLS's saved searches, or entered here. Each one is matched against every listing in scope.</p>
      <div class="panel"><h2>New buyer search</h2><form class="grid" id="f">
        <label class="full">Buyer's agent<select name="agentId" required>${agents.map((a) => `<option value="${a.id}">${esc(a.name)} – ${esc(a.officeName || a.sourceName)}</option>`).join('')}</select></label>
        <label>Search name<input name="name" placeholder="e.g. 3BR near the water"></label>
        <label>Country (ISO)<input name="country" required maxlength="2" placeholder="US"></label>
        <label>State / region<input name="state"></label>
        <label>Cities (comma separated)<input name="cities"></label>
        <label>Postal codes<input name="postalCodes"></label>
        <label>Min price<input name="priceMin" type="number"></label>
        <label>Max price<input name="priceMax" type="number"></label>
        <label>Currency<input name="currency" placeholder="USD"></label>
        <label>Min beds<input name="bedsMin" type="number" step="1"></label>
        <label>Min baths<input name="bathsMin" type="number" step="0.5"></label>
        <label>Min living area (sq ft)<input name="areaMin" type="number"></label>
        <label>Property types<input name="propertyTypes" placeholder="Single Family Residence, Condominium"></label>
        <label>Must have<input name="mustHave" placeholder="pool, garage, waterfront"></label>
        <label>Nice to have<input name="niceToHave" placeholder="view, fireplace"></label>
        <label>Built after<input name="yearBuiltMin" type="number"></label>
        <label>Email when score ≥<input name="minScore" type="number" value="75" min="0" max="100"></label>
        <div class="full"><button class="btn" type="submit">Save & match now</button></div></form></div>
      <div class="panel" id="list"></div>`;
    onSubmit($('#f', el), async (d) => {
      const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
      const locations = [
        ...list(d.cities).map((city) => ({ country: d.country, state: d.state, city })),
        ...list(d.postalCodes).map((postalCode) => ({ country: d.country, postalCode })),
      ];
      if (!locations.length) locations.push({ country: d.country, state: d.state });
      const criteria = {
        locations, price: { min: d.priceMin, max: d.priceMax, currency: d.currency },
        bedsMin: d.bedsMin, bathsMin: d.bathsMin, area: d.areaMin ? { min: Number(d.areaMin), unit: 'sqft' } : undefined,
        propertyTypes: list(d.propertyTypes), mustHave: list(d.mustHave), niceToHave: list(d.niceToHave), yearBuiltMin: d.yearBuiltMin,
      };
      const r = await api('/api/searches', { method: 'POST', body: { agentId: d.agentId, name: d.name, criteria, minScore: d.minScore } });
      toast(`Saved – ${r.matches.length} match(es) found and emailed`);
      route();
    });
    const rows = await api('/api/searches?limit=200');
    $('#list', el).innerHTML = `<table><tr><th>Search</th><th>Buyer's agent</th><th>Where</th><th>Budget</th><th>MLS</th><th></th></tr>
      ${rows.map((s) => {
        const c = s.criteria;
        const where = (c.locations || []).map((l) => l.city || l.postalCode || l.state || l.country).join(', ') + (c.geo ? ` ${c.geo.radiusKm} km radius` : '');
        return `<tr class="click" data-search="${s.id}"><td><b>${esc(s.name || s.searchKey)}</b>${s.parseError ? `<div class="err">${esc(s.parseError)}</div>` : ''}</td>
          <td>${esc(s.agentName || '')}</td><td>${esc(where)}</td>
          <td>${c.price ? `${c.price.min ? money(c.price.min, c.price.currency) + ' – ' : 'up to '}${money(c.price.max, c.price.currency)}` : '—'}</td>
          <td class="muted">${esc(s.sourceName)}</td><td>${s.active ? '' : '<span class="muted">inactive</span>'}</td></tr>`;
      }).join('')}</table>`;
    el.querySelectorAll('[data-search]').forEach((tr) => tr.addEventListener('click', async () => {
      const [s, ms] = await Promise.all([api(`/api/searches/${tr.dataset.search}`), api(`/api/matches?searchId=${tr.dataset.search}`)]);
      modal(`<h2>“${esc(s.name || s.searchKey)}”</h2>${s.rawQuery ? `<p class="muted">MLS query: <code>${esc(s.rawQuery)}</code></p>` : ''}
        <pre style="white-space:pre-wrap;background:#f8fafc;padding:10px;border-radius:8px">${esc(JSON.stringify(s.criteria, null, 2))}</pre>
        <h2>Matches</h2><div id="sm">${matchesTable(ms)}</div>`);
      bindMatchClicks($('#sm'));
    }));
  },

  async listings(el) {
    const agents = await api(`/api/agents?limit=500${META.app === 'pro' ? '&roster=1' : ''}`);
    el.innerHTML = `<h1>Listings</h1><p class="sub">Every new or changed listing is matched against all buyer searches in scope immediately.</p>
      <div class="panel"><h2>Add a listing</h2><form class="grid" id="f">
        <label class="full">Listing agent<select name="agentId" required>${agents.map((a) => `<option value="${a.id}">${esc(a.name)} – ${esc(a.officeName || a.sourceName)}</option>`).join('')}</select></label>
        <label>Address<input name="address" required></label><label>City<input name="city" required></label>
        <label>State / region<input name="state"></label><label>Postal code<input name="postalCode"></label>
        <label>Country (ISO)<input name="country" required maxlength="2" placeholder="US"></label>
        <label>Price<input name="price" type="number" required></label><label>Currency<input name="currency" placeholder="USD"></label>
        <label>Beds<input name="beds" type="number"></label><label>Baths<input name="baths" type="number" step="0.5"></label>
        <label>Living area (sq ft)<input name="area" type="number"></label>
        <label>Property type<input name="propertySubType" placeholder="Single Family Residence"></label>
        <label>Year built<input name="yearBuilt" type="number"></label>
        <label>Features<input name="features" placeholder="pool, garage"></label>
        <div class="full"><button class="btn" type="submit">Add & match now</button></div></form></div>
      <div class="panel"><div class="row" style="margin-bottom:10px"><input id="q" class="grow" placeholder="Address, city, postal code or MLS#"><button class="btn ghost" id="go">Search</button></div><div id="list"></div></div>`;
    onSubmit($('#f', el), async (d) => {
      const r = await api('/api/listings', { method: 'POST', body: { ...d, propertyType: 'Residential' } });
      toast(`Listing added – ${r.matches.length} buyer match(es) found and emailed`);
      route();
    });
    const load = async () => {
      const rows = await api(`/api/listings?limit=200&q=${encodeURIComponent($('#q', el).value)}`);
      $('#list', el).innerHTML = `<table><tr><th>Home</th><th>Price</th><th>Details</th><th>Status</th><th>Listing agent</th><th>Matches</th></tr>
        ${rows.map((l) => `<tr class="click" data-listing="${l.id}"><td><b>${esc(l.address)}</b><div class="muted">${esc(l.city)}, ${esc(l.state || '')} ${esc(l.postalCode || '')} ${esc(l.country)}</div></td>
          <td>${money(l.price, l.currency)}</td><td>${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba<div class="muted">${esc(l.propertySubType || l.propertyType || '')}</div></td>
          <td>${esc(l.status)}</td><td>${esc(l.agentName || '')}<div class="muted">${esc(l.sourceName)}</div></td><td><button class="btn small ghost">View</button></td></tr>`).join('')}</table>`;
      el.querySelectorAll('[data-listing]').forEach((tr) => tr.addEventListener('click', async () => {
        const ms = await api(`/api/matches?listingId=${tr.dataset.listing}`);
        modal(`<h2>Buyer matches for this listing</h2><div id="lm">${matchesTable(ms)}</div>`);
        bindMatchClicks($('#lm'));
      }));
    };
    $('#go', el).addEventListener('click', load);
    $('#q', el).addEventListener('keydown', (e) => e.key === 'Enter' && load());
    load();
  },

  async matches(el) {
    el.innerHTML = `<h1>Matches</h1><p class="sub">Click a match for the full breakdown of what matched and what didn't.</p>
      <div class="panel"><div class="row" style="margin-bottom:10px">Minimum score <select id="min"><option value="">Any</option><option>90</option><option>80</option><option>70</option></select></div><div id="list"></div></div>`;
    const load = async () => {
      $('#list', el).innerHTML = matchesTable(await api(`/api/matches?limit=300&minScore=${$('#min', el).value}`));
      bindMatchClicks(el);
    };
    $('#min', el).addEventListener('change', load);
    load();
  },

  async fsbo(el) {
    el.innerHTML = `<h1>For sale by owner</h1>
      <p class="sub">Homes owners sell themselves, from the public <a href="/sell.html" target="_blank">sell your home</a> form or a licensed FSBO data feed. They are matched against every buyer search; AgentMatch Pro buyer's agents get the match with the seller's details and estimated value.</p>
      <div class="panel" id="list">Loading…</div>
      <div class="panel"><h2>Import from an FSBO data feed</h2>
        <p class="muted">JSON array of homes: sellerName, sellerEmail, sellerPhone, address, city, state, postalCode, country, price, currency, beds, baths, area (sq ft), propertySubType, features. Only import homes whose owners agreed to be contacted.</p>
        <form id="f-imp"><textarea name="records" placeholder='[{"sellerName":"…","sellerEmail":"…","address":"…","city":"…","country":"US","price":500000}]'></textarea>
        <div class="row" style="margin-top:8px"><button class="btn" type="submit">Import</button></div></form></div>`;
    const rows = await api('/api/listings?kind=fsbo&limit=300');
    $('#list', el).innerHTML = rows.length ? `<table><tr><th>Home</th><th>Price</th><th>Details</th><th>Seller</th><th>Status</th></tr>
      ${rows.map((l) => `<tr class="click" data-listing="${l.id}"><td><b>${esc(l.address)}</b><div class="muted">${esc(l.city)}, ${esc(l.state || '')} ${esc(l.postalCode || '')} ${esc(l.country)}</div></td>
        <td>${money(l.price, l.currency)}</td><td>${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba<div class="muted">${esc(l.propertySubType || '')}</div></td>
        <td>${esc(l.seller?.name)}<div class="muted">${esc(l.seller?.email)} ${esc(l.seller?.phone || '')}</div></td><td>${esc(l.status)}</td></tr>`).join('')}</table>`
      : '<p class="muted">No for-sale-by-owner homes yet.</p>';
    el.querySelectorAll('[data-listing]').forEach((tr) => tr.addEventListener('click', async () => {
      const [l, ms] = await Promise.all([api(`/api/listings/${tr.dataset.listing}`), api(`/api/matches?listingId=${tr.dataset.listing}`)]);
      modal(`<h2>${fsboTag} ${esc(l.address)}, ${esc(l.city)}</h2><p class="muted">${money(l.price, l.currency)} · ${l.beds ?? '?'} bd · ${l.baths ?? '?'} ba · ${sqft(l.areaSqm)}</p>
        <div class="two">${sellerBox(l.seller)}${valuationBox(l.valuation, l)}</div>
        <h2 style="margin-top:16px">Matching buyers (${ms.length})</h2><div id="fm">${matchesTable(ms)}</div>`);
      bindMatchClicks($('#fm'));
    }));
    onSubmit($('#f-imp', el), async (d) => {
      let records;
      try { records = JSON.parse(d.records || '[]'); } catch { throw new Error('Not valid JSON'); }
      const r = await api('/api/fsbo/import', { method: 'POST', body: { records } });
      toast(`Imported ${r.imported} – ${r.matches} buyer matches${r.errors.length ? `, ${r.errors.length} errors` : ''}`);
      route();
    });
  },

  async network(el) {
    el.innerHTML = '<h1>Network matches</h1><p class="sub">Every match the AgentMatch Global Network found for your agents, on either side, including for-sale-by-owner homes. Click one for the full breakdown, home value and contact details.</p><div class="panel" id="list">Loading…</div>';
    try {
      const rows = await api('/api/network-matches');
      $('#list', el).innerHTML = rows.length ? matchesTable(rows) : '<p class="muted">No network matches yet. Turn on the network link under Account.</p>';
      bindMatchClicks($('#list', el), '/api/network-matches');
    } catch (e) { $('#list', el).innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  },

  async outbox(el) {
    const rows = await api('/api/outbox?limit=300');
    el.innerHTML = `<h1>Emails</h1><p class="sub">Every buyer's agent gets an email about a potential match. Pro agents get the full version, listing agents on Pro hear when their listing matches, and Pro buyer's agents get for-sale-by-owner matches.</p>
      <div class="panel"><table><tr><th>To</th><th>Type</th><th>Subject</th><th>Status</th><th>Created</th></tr>
      ${rows.map((e) => `<tr class="click" data-email="${e.id}"><td>${esc(e.to_name || '')}<div class="muted">${esc(e.to_email)}</div></td>
        <td>${esc(EMAIL_KINDS[e.kind] || e.kind)}</td><td>${esc(e.subject)}</td>
        <td class="${e.status === 'sent' ? 'ok' : e.status === 'failed' ? 'err' : 'muted'}">${esc(e.status)}${e.error ? `<div class="muted">${esc(e.error)}</div>` : ''}</td>
        <td class="muted">${when(e.created_at)}</td></tr>`).join('')}</table></div>`;
    el.querySelectorAll('[data-email]').forEach((tr) => tr.addEventListener('click', async () => {
      const e = await api(`/api/outbox/${tr.dataset.email}`);
      modal(`<p><b>To:</b> ${esc(e.to_name)} &lt;${esc(e.to_email)}&gt;<br><b>Subject:</b> ${esc(e.subject)}</p><iframe class="email" sandbox></iframe>`);
      $('#modal iframe').srcdoc = e.html;
    }));
  },

  async plans(el) {
    const [subs, tenants] = await Promise.all([api('/api/subscriptions'), api('/api/tenants')]);
    el.innerHTML = `<h1>Plans & Pro accounts</h1>
      <p class="sub">${META.requireSubscription ? "Every buyer's agent gets free potential-match emails. Agents covered by AgentMatch Pro (bought for them, their office, or by their company's Pro account) also get the full breakdown and home value, emails when their listings match a buyer, and for-sale-by-owner matches with the seller's details." : 'REQUIRE_SUBSCRIPTION=false: every agent gets the Pro emails.'}</p>
      <div class="two"><div class="panel"><h2>Add a plan</h2><form class="grid" id="f-sub">
        <label>Covers<select name="scope"><option value="agent">One agent (agent ID)</option><option value="office">An office ("sourceId:officeKey")</option><option value="source">An entire MLS or Pro account (source ID)</option></select></label>
        <label>Reference<input name="ref" required placeholder="e.g. 12 or 1:LI-NSRG"></label>
        <label>Plan<input name="plan" value="pro"></label><label>Expires<input name="expiresAt" type="date"></label>
        <div class="full"><button class="btn" type="submit">Add plan</button></div></form></div>
      <div class="panel"><h2>New AgentMatch Pro account</h2><p class="muted">Create the API key for a company or individual agent who bought AgentMatch Pro. Every agent they add gets the Pro emails.</p>
        <form class="row" id="f-ten"><input name="name" class="grow" required placeholder="Company or agent name"><button class="btn" type="submit">Create key</button></form><div id="key"></div></div></div>
      <div class="panel"><h2>Plans</h2><table><tr><th>ID</th><th>Covers</th><th>Plan</th><th>Status</th><th>Expires</th><th></th></tr>
        ${subs.map((s) => `<tr><td>${s.id}</td><td>${esc(s.scope)} ${esc(s.ref)}</td><td>${esc(s.plan)}</td><td>${esc(s.status)}</td><td>${esc(s.expires_at || '—')}</td>
        <td>${s.status === 'active' ? `<button class="btn small ghost" data-cancel="${s.id}">Cancel</button>` : ''}</td></tr>`).join('')}</table></div>
      <div class="panel"><h2>Pro accounts</h2><table><tr><th>Account</th><th>Source ID</th><th>Since</th></tr>
        ${tenants.map((t) => `<tr><td>${esc(t.name)}</td><td>${t.source_id}</td><td>${when(t.created_at)}</td></tr>`).join('')}</table></div>`;
    onSubmit($('#f-sub', el), async (d) => { const r = await api('/api/subscriptions', { method: 'POST', body: d }); toast(`Plan added – ${r.rematched} new match(es)`); route(); });
    onSubmit($('#f-ten', el), async (d) => {
      const t = await api('/api/tenants', { method: 'POST', body: d });
      $('#key', el).innerHTML = `<p>API key for <b>${esc(t.name)}</b> (shown once):</p><code style="word-break:break-all">${esc(t.apiKey)}</code>`;
    });
    el.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => { await api(`/api/subscriptions/${b.dataset.cancel}`, { method: 'DELETE' }); route(); }));
  },

  async company(el) {
    const c = await api('/api/company');
    el.innerHTML = `<h1>Account</h1><p class="sub">Link this account to the AgentMatch Global Network with the API key you received when you bought AgentMatch Pro. Every agent on the account then gets the Pro emails: the full breakdown and home value, emails when their listings match a buyer, and for-sale-by-owner matches with the seller's details.</p>
      <div class="panel"><form class="grid" id="f">
        <label>Account type<select name="accountType"><option value="company" ${c.accountType !== 'individual' ? 'selected' : ''}>Company</option><option value="individual" ${c.accountType === 'individual' ? 'selected' : ''}>Individual agent</option></select></label>
        <label>Company or agent name<input name="name" value="${esc(c.name || '')}" required></label>
        <label>Global Network URL<input name="globalUrl" value="${esc(c.globalUrl || '')}" placeholder="https://network.agentmatch.com"></label>
        <label>Global Network API key<input name="globalApiKey" type="password" value="${esc(c.globalApiKey || '')}"></label>
        <label class="full" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="shareToGlobal" ${c.shareToGlobal ? 'checked' : ''}> Link to the global network (shares our agents, listings and buyer searches)</label>
        <div class="full row"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" id="push">Push now</button></div></form>
        ${c.lastPush ? `<p class="muted">Last push ${when(c.lastPush.at)}: ${c.lastPush.agents} agents, ${c.lastPush.listings} listings, ${c.lastPush.searches} searches, ${c.lastPush.matches} new network matches${c.lastPush.errors?.length ? ` <span class="err">(${c.lastPush.errors.length} errors)</span>` : ''}</p>` : ''}</div>`;
    onSubmit($('#f', el), async (d) => { await api('/api/company', { method: 'PUT', body: d }); toast('Saved'); await loadMeta(); route(); });
    $('#push', el).addEventListener('click', async () => {
      try { const r = await api('/api/federation/push?full=1', { method: 'POST' }); toast(r.skipped || `Pushed – ${r.matches} new network matches`); route(); } catch (e) { toast(e.message); }
    });
  },
};

const TABS = {
  global: [['dashboard', 'Dashboard'], ['sources', 'MLS connections'], ['agents', 'Agents'], ['searches', 'Buyer searches'],
    ['listings', 'Listings'], ['fsbo', 'For sale by owner'], ['matches', 'Matches'], ['outbox', 'Emails'], ['plans', 'Plans & Pro accounts']],
  pro: [['dashboard', 'Dashboard'], ['company', 'Account'], ['sources', 'MLS link'], ['agents', 'Our agents'],
    ['searches', 'Buyer searches'], ['listings', 'Listings'], ['matches', 'Matches'], ['network', 'Network matches'], ['outbox', 'Emails']],
};

async function route() {
  if ($('#modal').open) $('#modal').close();
  const name = location.hash.slice(1) || 'dashboard';
  const tabs = TABS[META.app];
  $('#tabs').innerHTML = tabs.map(([k, l]) => `<a href="#${k}" class="${k === name ? 'active' : ''}">${l}</a>`).join('');
  const el = $('#view');
  el.innerHTML = '<p class="muted">Loading…</p>';
  try {
    await (views[name] || views.dashboard)(el);
  } catch (e) {
    el.innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}

async function loadMeta() {
  META = await api('/api/meta');
  $('#app-name').textContent = META.app === 'pro' && META.company?.name ? `${META.company.name} · AgentMatch Pro` : META.name;
  document.title = META.name;
}

window.addEventListener('hashchange', route);
loadMeta().then(route);
