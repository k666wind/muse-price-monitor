'use strict';

/* 產品價錢監察 PWA
- 同一 product_group（同一款產品、唔同商店）合併成一個 tile，逐間商店一行。
- 統計四格可撳嚟篩選，再撳取消；tag 可新增 / 刪除 / 篩選；逐間商店可刪除（多重確認）。
- Tag / 刪除預設儲喺呢部裝置 localStorage；設定咗 GitHub token 就會同步去 repo 嘅 JSON。
*/

const STOCK_LABEL = { in_stock: '有貨', out_of_stock: '冇貨', limited: '剩少量', unknown: '唔肯定'};
const STOCK_CLASS = { in_stock: 'stock-in', out_of_stock: 'stock-out', limited: 'stock-low', unknown: 'stock-unknown'};
const STORE_COLORS = ['#38bdf8', '#4ade80', '#f59e0b', '#f472b6', '#a78bfa', '#f87171', '#2dd4bf'];
const LOCAL_KEY = 'price-monitor-local-v1';
const TOKEN_KEY = 'price-monitor-github-token';
const GH_OWNER = 'k666wind';
const GH_REPO = 'muse-price-monitor';
const GH_BRANCH = 'main';

let productDefs = []; // data/products.json
let latestList = []; // data/latest.json
let history = []; // data/history.json entries
let groups = []; // 合併後 tile
let charts = {};
let statFilter = 'all'; // all | in_stock | below | promo | out_of_stock
let activeTag = null;

let localState = loadLocalState();

function loadLocalState() {
try {
const raw = localStorage.getItem(LOCAL_KEY);
if (raw) {
const parsed = JSON.parse(raw);
return {
tagsByGroup: parsed.tagsByGroup || {},
removedIds: Array.isArray(parsed.removedIds)? parsed.removedIds: []
};
}
} catch (e) { /* ignore */}
return { tagsByGroup: {}, removedIds: []};
}

function saveLocalState() {
localStorage.setItem(LOCAL_KEY, JSON.stringify(localState));
renderLocalStateInfo();
}

function escapeHtml(s) {
return String(s?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

function safeUrl(url) {
try {
const u = new URL(url);
return (u.protocol === 'https:' || u.protocol === 'http:')? u.href: '';
} catch (e) { return '';}
}

function fmtPrice(value, currency) {
if (value === null || value === undefined || value === '') return '—';
const symbol = currency === 'GBP'? '£': currency === 'HKD'? 'HK$': currency === 'USD'? '$': '';
return symbol + Number(value).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2});
}

function fmtPct(value) {
if (value === null || value === undefined ||!isFinite(value)) return '—';
return (value > 0? '+': '') + (value * 100).toFixed(1) + '%';
}

function unitPrice(p) {
const v = p.unit_price?? p.current_price;
return (v === null || v === undefined)? null: Number(v);
}

function isBelowBaseline(p) {
const current = unitPrice(p);
return current!== null && p.baseline_price!= null && current <= Number(p.baseline_price);
}

async function loadJson(path) {
const res = await fetch(path + '?v=' + Date.now(), { cache: 'no-store'});
if (!res.ok) throw new Error('讀唔到 ' + path);
return res.json();
}

/* ---------- 合併產品 ---------- */

function normalizeTags(tags) {
const seen = new Set();
const out = [];
(Array.isArray(tags)? tags: []).forEach((t) => {
const tag = String(t).trim();
const key = tag.toLowerCase();
if (tag &&!seen.has(key)) { seen.add(key); out.push(tag);}
});
return out;
}

function buildGroups() {
const latestById = new Map(latestList.map((p) => [p.product_id || p.id, p]));
const defIds = new Set(productDefs.map((p) => p.id));
const merged = [];

productDefs.forEach((def) => {
const latest = latestById.get(def.id) || {};
merged.push({...def,...latest, product_id: def.id, id: def.id, tags: def.tags?? latest.tags?? []});
});
// latest 有、products 冇（例如啱啱喺 PWA 刪咗但未同步）就唔再顯示，以 products.json 為準；
// 如果 products.json 讀唔到（productDefs 空），就用 latest 顯示。
if (!productDefs.length) {
latestList.forEach((p) => merged.push({...p, id: p.product_id || p.id}));
}

const removed = new Set(localState.removedIds);
const byGroup = new Map();
merged.filter((p) =>!removed.has(p.product_id || p.id)).forEach((p) => {
const key = p.product_group || p.product_id || p.id;
if (!byGroup.has(key)) byGroup.set(key, { key, name: p.name || key, stores: [], tags: []});
const group = byGroup.get(key);
group.stores.push(p);
group.tags = normalizeTags([...group.tags,...(p.tags || [])]);
});

groups = [...byGroup.values()].map((group) => {
// 本地改過 tag 嘅 group，以本地版本為準（包括刪晒 tag）
if (Object.prototype.hasOwnProperty.call(localState.tagsByGroup, group.key)) {
group.tags = normalizeTags(localState.tagsByGroup[group.key]);
}
group.stores.sort((a, b) => {
const pa = unitPrice(a); const pb = unitPrice(b);
if (pa === null && pb === null) return String(a.store).localeCompare(String(b.store));
if (pa === null) return 1;
if (pb === null) return -1;
return pa - pb;
});
return group;
});
}

function groupMatches(group, filter) {
if (filter === 'all') return true;
if (filter === 'in_stock') return group.stores.some((p) => p.stock_status === 'in_stock');
if (filter === 'out_of_stock') return group.stores.some((p) => p.stock_status === 'out_of_stock');
if (filter === 'below') return group.stores.some(isBelowBaseline);
if (filter === 'promo') return group.stores.some((p) => p.promo);
return true;
}

/* ---------- 渲染 ---------- */

function renderSummary() {
document.getElementById('stat-total').textContent = groups.length;
document.getElementById('stat-instock').textContent = groups.filter((g) => groupMatches(g, 'in_stock')).length;
document.getElementById('stat-below').textContent = groups.filter((g) => groupMatches(g, 'below')).length;
document.getElementById('stat-promo').textContent = groups.filter((g) => groupMatches(g, 'promo')).length;
document.querySelectorAll('[data-stat-filter]').forEach((el) => {
const active = el.dataset.statFilter === statFilter;
el.classList.toggle('active', active);
el.setAttribute('aria-pressed', active? 'true': 'false');
});
}

function renderTagFilter() {
const counts = new Map();
groups.forEach((g) => g.tags.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
const el = document.getElementById('tag-filter');
if (!counts.size) {
el.innerHTML = '<span class="label">Tag：</span><span class="muted">未有 tag，喺產品 tile 入面加一個啦。</span>';
return;
}
const chips = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
.map(([tag, n]) => `<button type="button" class="chip ${activeTag === tag? 'active': ''}" data-tag-filter="${escapeHtml(tag)}">${escapeHtml(tag)} (${n})</button>`)
.join('');
el.innerHTML = `<span class="label">Tag 篩選：</span>${chips}` +
(activeTag? '<button type="button" class="chip" data-tag-filter="">全部 tag</button>': '');
}

function historyFor(id) {
return history
.filter((e) => e.product_id === id && (e.unit_price?? e.price)!== null && (e.unit_price?? e.price)!== undefined)
.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function stockHistoryFor(id) {
return history.filter((e) => e.product_id === id).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function storeLine(group, p, isCheapest) {
const id = p.product_id || p.id;
const current = unitPrice(p);
const listed = p.listed_price?? p.current_price;
const baseline = p.baseline_price;
const diff = current!== null && baseline? (current - baseline) / baseline: null;
const below = isBelowBaseline(p);
const targetHit = p.target_price!= null && current!== null && current <= Number(p.target_price);
const sh = stockHistoryFor(id);
const stockDots = sh.length
? sh.map((e) => `<span class="dot ${STOCK_CLASS[e.stock_status] || 'stock-unknown'}" title="${escapeHtml(e.date)}：${escapeHtml(STOCK_LABEL[e.stock_status] || e.stock_status)}"></span>`).join('')
: '<span class="muted">未有存貨歷史</span>';
const url = safeUrl(p.url);

return `<div class="store-line">
<div class="store-head">
<span class="store-name">${escapeHtml(p.store || '商店')}${p.variant? ' · ' + escapeHtml(p.variant): ''}</span>
<span class="actions">
<span class="badge ${STOCK_CLASS[p.stock_status] || 'stock-unknown'}">${STOCK_LABEL[p.stock_status] || '唔肯定'}</span>
<button type="button" class="delete-btn" data-delete-store="${escapeHtml(id)}" title="刪除呢間商店嘅監察數據">🗑 刪除</button>
</span>
</div>
<div class="price-row">
<div><div class="label">單位價</div><div class="price">${fmtPrice(current, p.currency)}</div></div>
<div><div class="label">標價（單件）</div><div class="baseline">${fmtPrice(listed, p.currency)}</div></div>
<div><div class="label">Baseline（單位價）</div><div class="baseline">${fmtPrice(baseline, p.currency)}</div></div>
<div><div class="label">對比 baseline</div><div class="diff ${below? 'good': 'bad'}">${fmtPct(diff)}</div></div>
</div>
<div class="tags">
${isCheapest? '<span class="tag tag-cheapest">呢間最平</span>': ''}
${below? '<span class="tag tag-below">平過 baseline</span>': ''}
${targetHit? `<span class="tag tag-target">到目標價 ${fmtPrice(p.target_price, p.currency)}</span>`: (p.target_price!= null? `<span class="tag">目標價 ${fmtPrice(p.target_price, p.currency)}</span>`: '')}
${p.promo
? `<span class="tag tag-promo">Promotion：${escapeHtml(p.promo_text || '')}${p.promo_total_price!= null? ` · 總共 ${fmtPrice(p.promo_total_price, p.currency)}`: ''}${p.promo_quantity? ` · 要買 ${escapeHtml(p.promo_quantity)} 件，每件 ${fmtPrice(current, p.currency)}`: ''}</span>`
: '<span class="tag tag-off">無 promotion</span>'}
${p.reminder_flag? '<span class="tag">有提醒</span>': '<span class="tag tag-off">冇提醒</span>'}
</div>
${p.stock_note? `<p class="muted">${escapeHtml(p.stock_note)}</p>`: ''}
<div class="stock-history"><span class="label">存貨歷史</span><div class="dots">${stockDots}</div>${sh.length? `<span class="muted">${escapeHtml(sh[0].date)} → ${escapeHtml(sh[sh.length - 1].date)}</span>`: ''}</div>
<div class="store-foot">
<span class="muted">最後檢查：${p.checked_at? escapeHtml(String(p.checked_at).slice(0, 16).replace('T', ' ')): '未檢查'}</span>
${url? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">去 ${escapeHtml(p.store || '商店')} →</a>`: ''}
</div>
</div>`;
}

function groupCard(group) {
const priced = group.stores.filter((p) => unitPrice(p)!== null);
const cheapestId = priced.length > 1? (priced[0].product_id || priced[0].id): null;
const tagsHtml = group.tags.map((tag) =>
`<span class="ptag"><span class="tag-name" data-tag-filter="${escapeHtml(tag)}" title="撳嚟用呢個 tag 篩選">${escapeHtml(tag)}</span><button type="button" data-remove-tag="${escapeHtml(tag)}" data-group="${escapeHtml(group.key)}" title="移除 tag" aria-label="移除 tag ${escapeHtml(tag)}">×</button></span>`
).join('');
const hasChart = group.stores.some((p) => historyFor(p.product_id || p.id).length >= 2);

return `<article class="card" data-group="${escapeHtml(group.key)}">
<h2>${escapeHtml(group.name)}</h2>
<p class="muted">${group.stores.length} 間商店${priced.length? ` · 最平單位價 ${fmtPrice(unitPrice(priced[0]), priced[0].currency)}（${escapeHtml(priced[0].store || '')}）`: ''}</p>
<div class="product-tags">
${tagsHtml}
<span class="add-tag">
<input type="text" placeholder="加 tag…" maxlength="40" data-tag-input="${escapeHtml(group.key)}" aria-label="為 ${escapeHtml(group.name)} 加 tag">
<button type="button" data-add-tag="${escapeHtml(group.key)}">加 tag</button>
</span>
</div>
${group.stores.map((p) => storeLine(group, p, (p.product_id || p.id) === cheapestId)).join('')}
<div class="chart-wrap">
${hasChart? `<canvas id="chart-${escapeHtml(group.key)}"></canvas>`: '<p class="muted">價錢走勢：需要至少 2 日紀錄。</p>'}
</div>
</article>`;
}

function visibleGroups() {
const q = document.getElementById('search').value.trim().toLowerCase();
return groups.filter((group) => {
if (!groupMatches(group, statFilter)) return false;
if (activeTag &&!group.tags.some((t) => t.toLowerCase() === activeTag.toLowerCase())) return false;
if (!q) return true;
const haystack = [group.name,...group.tags,...group.stores.map((p) => p.store || '')].join(' ').toLowerCase();
return haystack.includes(q);
});
}

function render() {
buildGroups();
renderSummary();
renderTagFilter();
const visible = visibleGroups();
document.getElementById('list').innerHTML = visible.map(groupCard).join('');
const empty = document.getElementById('empty');
if (!visible.length) {
empty.style.display = 'block';
empty.textContent = groups.length
? '冇產品符合而家嘅篩選。撳多次統計格或者清除 tag / 搜尋就可以顯示返全部。'
: '未有產品。請喺 data/products.json 加產品，等每日檢查跑完，呢度就會顯示價錢同走勢。';
} else {
empty.style.display = 'none';
}
drawCharts(visible);
renderLocalStateInfo();
}

function drawCharts(visible) {
if (!window.Chart) return;
Object.values(charts).forEach((c) => c.destroy());
charts = {};
visible.forEach((group) => {
const canvas = document.getElementById('chart-' + group.key);
if (!canvas) return;
const dates = [...new Set(group.stores.flatMap((p) => historyFor(p.product_id || p.id).map((e) => e.date)))].sort();
if (dates.length < 2) return;
const datasets = [];
group.stores.forEach((p, i) => {
const byDate = new Map(historyFor(p.product_id || p.id).map((e) => [e.date, e.unit_price?? e.price]));
const color = STORE_COLORS[i % STORE_COLORS.length];
datasets.push({
label: (p.store || '商店') + ' 單位價',
data: dates.map((d) => byDate.has(d)? byDate.get(d): null),
borderColor: color, backgroundColor: color + '26', fill: false,
tension: 0.25, pointRadius: 3, spanGaps: true
});
if (p.baseline_price!= null) {
datasets.push({
label: (p.store || '商店') + ' baseline ' + fmtPrice(p.baseline_price, p.currency),
data: dates.map(() => p.baseline_price),
borderColor: color, borderDash: [6, 4], pointRadius: 0, fill: false
});
}
});
charts[group.key] = new Chart(canvas, {
type: 'line',
data: { labels: dates, datasets},
options: {
responsive: true, maintainAspectRatio: false,
plugins: { legend: { labels: { color: '#94a3b8', boxWidth: 12}}},
scales: { x: { ticks: { color: '#94a3b8', maxTicksLimit: 6}}, y: { ticks: { color: '#94a3b8'}}}
}
});
});
}

function renderLocalStateInfo() {
const el = document.getElementById('local-state-info');
if (!el) return;
const tagGroups = Object.keys(localState.tagsByGroup).length;
const hasToken = Boolean(localStorage.getItem(TOKEN_KEY));
el.textContent = `本地狀態：${tagGroups} 個產品嘅 tag 已喺呢部裝置修改，${localState.removedIds.length} 間商店已隱藏／刪除；GitHub token ${hasToken? '已設定，會自動同步': '未設定，只儲本地（可用匯出備份）'}。`;
}

function setSyncStatus(text) {
document.getElementById('sync-status').textContent = text || '';
}

/* ---------- Tag / 刪除 ---------- */

async function setGroupTags(groupKey, tags) {
localState.tagsByGroup[groupKey] = normalizeTags(tags);
saveLocalState();
render();
await syncToGitHub('Update product tags from PWA');
}

async function addTag(groupKey, rawTag) {
const tag = String(rawTag || '').trim();
if (!tag) return;
const group = groups.find((g) => g.key === groupKey);
if (!group) return;
if (group.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
setSyncStatus(`Tag「${tag}」已經存在。`);
return;
}
await setGroupTags(groupKey, [...group.tags, tag]);
}

async function removeTag(groupKey, tag) {
const group = groups.find((g) => g.key === groupKey);
if (!group) return;
if (!window.confirm(`移除 tag「${tag}」？`)) return;
await setGroupTags(groupKey, group.tags.filter((t) => t!== tag));
if (activeTag === tag) activeTag = null;
render();
}

async function deleteStore(productId) {
let group = null; let store = null;
groups.forEach((g) => g.stores.forEach((p) => {
if ((p.product_id || p.id) === productId) { group = g; store = p;}
}));
if (!store) return;
const storeName = store.store || productId;
const hasToken = Boolean(localStorage.getItem(TOKEN_KEY));

// 多重確認，避免錯手
if (!window.confirm(`確定要刪除「${group.name} — ${storeName}」嘅監察數據？`)) return;
if (!window.confirm(`刪除之後，呢間商店唔會再被監察，價錢同存貨歷史亦會移除。${hasToken? '會同步更新 GitHub 嘅 products.json、latest.json 同 history.json。': '未設定 GitHub token，所以只會喺呢部裝置隱藏；要喺 GitHub 真正刪除，請匯出 products.json 上傳，或者叫千夏幫你刪。'}真係刪除？`)) return;
const typed = window.prompt(`請輸入商店名「${storeName}」嚟確認刪除：`);
if (typed === null) return;
if (typed.trim()!== storeName) {
window.alert('輸入嘅商店名唔啱，已取消刪除。');
return;
}

if (!localState.removedIds.includes(productId)) localState.removedIds.push(productId);
saveLocalState();
render();
setSyncStatus(`已刪除「${group.name} — ${storeName}」${hasToken? '，同步去 GitHub 中…': '（本地隱藏，未同步 GitHub）'}。`);
await syncToGitHub(`Remove ${productId} from price monitor (PWA)`);
}

/* ---------- GitHub 同步（可選 token） ---------- */

function mergedProductsJson() {
const removed = new Set(localState.removedIds);
const products = productDefs
.filter((p) =>!removed.has(p.id))
.map((p) => {
const key = p.product_group || p.id;
const tags = Object.prototype.hasOwnProperty.call(localState.tagsByGroup, key)
? normalizeTags(localState.tagsByGroup[key])
: normalizeTags(p.tags || []);
return {...p, tags};
});
return { version: 1, note: '要監察嘅產品清單。baseline_price 和 target_price 都是「單位價」（每件）。product_group 相同代表同一款產品、不同賣家。tags 係產品標籤，同一 product_group 共用。', products};
}

async function ghApi(path, options) {
const token = localStorage.getItem(TOKEN_KEY);
const res = await fetch('https://api.github.com' + path, {
...options,
headers: {
'Accept': 'application/vnd.github+json',
'Authorization': 'Bearer ' + token,
'X-GitHub-Api-Version': '2022-11-28',
...(options && options.body? { 'Content-Type': 'application/json'}: {})
}
});
if (!res.ok) {
let detail = '';
try { detail = (await res.json()).message || '';} catch (e) { /* ignore */}
throw new Error(`GitHub API ${res.status}${detail? '：' + detail: ''}`);
}
return res.status === 204? null: res.json();
}

function toBase64Utf8(text) {
const bytes = new TextEncoder().encode(text);
let binary = '';
bytes.forEach((b) => { binary += String.fromCharCode(b);});
return btoa(binary);
}

async function syncToGitHub(message) {
const token = localStorage.getItem(TOKEN_KEY);
if (!token) {
setSyncStatus('已儲喺呢部裝置。未設定 GitHub token，所以未同步去 products.json；可以喺下面設定 token，或者匯出 products.json。');
return false;
}
try {
setSyncStatus('同步去 GitHub 中…');
const removed = new Set(localState.removedIds);
const files = {
'data/products.json': mergedProductsJson(),
'data/latest.json': {
generated_at: new Date().toISOString().replace(/\.\d+Z$/, '+00:00'),
note: '每款產品最新狀態，由每日監察更新。baseline_price / target_price 都是單位價；current_price 是單位價（已計 promotion），listed_price 是單件標價。',
products: latestList.filter((p) =>!removed.has(p.product_id || p.id))
},
'data/history.json': {
note: '每日價錢同存貨紀錄，同一日同一產品只留最新一筆。',
entries: history.filter((e) =>!removed.has(e.product_id))
}
};
// 用 Git Trees API 一次 commit 改晒三個檔
const ref = await ghApi(`/repos/${GH_OWNER}/${GH_REPO}/git/ref/heads/${GH_BRANCH}`);
const headSha = ref.object.sha;
const headCommit = await ghApi(`/repos/${GH_OWNER}/${GH_REPO}/git/commits/${headSha}`);
const treeItems = [];
for (const [path, obj] of Object.entries(files)) {
const blob = await ghApi(`/repos/${GH_OWNER}/${GH_REPO}/git/blobs`, {
method: 'POST',
body: JSON.stringify({ content: toBase64Utf8(JSON.stringify(obj, null, 2) + '\n'), encoding: 'base64'})
});
treeItems.push({ path, mode: '100644', type: 'blob', sha: blob.sha});
}
const tree = await ghApi(`/repos/${GH_OWNER}/${GH_REPO}/git/trees`, {
method: 'POST',
body: JSON.stringify({ base_tree: headCommit.tree.sha, tree: treeItems})
});
const commit = await ghApi(`/repos/${GH_OWNER}/${GH_REPO}/git/commits`, {
method: 'POST',
body: JSON.stringify({ message, tree: tree.sha, parents: [headSha]})
});
await ghApi(`/repos/${GH_OWNER}/${GH_REPO}/git/refs/heads/${GH_BRANCH}`, {
method: 'PATCH',
body: JSON.stringify({ sha: commit.sha})
});
// 同步成功後，本地數據以 GitHub 為準
productDefs = files['data/products.json'].products;
latestList = files['data/latest.json'].products;
history = files['data/history.json'].entries;
setSyncStatus(`已同步去 GitHub（commit ${commit.sha.slice(0, 7)}），tag / 刪除已寫入 products.json。`);
render();
return true;
} catch (err) {
setSyncStatus('同步去 GitHub 失敗：' + err.message + '。本地變更仍然保留喺呢部裝置，可以檢查 token 權限後再撳「同步本地 tag / 刪除到 GitHub」。');
return false;
}
}

/* ---------- 匯出 / 匯入 ---------- */

function downloadJson(filename, obj) {
const blob = new Blob([JSON.stringify(obj, null, 2) + '\n'], { type: 'application/json'});
const a = document.createElement('a');
a.href = URL.createObjectURL(blob);
a.download = filename;
a.click();
URL.revokeObjectURL(a.href);
}

/* ---------- 事件 ---------- */

function setStatFilter(filter) {
statFilter = filter;
const select = document.getElementById('filter');
select.value = ['all', 'below', 'in_stock', 'out_of_stock', 'promo'].includes(filter)? filter: 'all';
render();
}

function bindEvents() {
document.querySelectorAll('[data-stat-filter]').forEach((el) => {
el.addEventListener('click', () => {
const filter = el.dataset.statFilter;
// 再撳同一格就取消篩選；撳「監察中產品」顯示全部
if (filter === 'all' || statFilter === filter) {
activeTag = null;
document.getElementById('search').value = '';
setStatFilter('all');
} else {
setStatFilter(filter);
}
});
});
document.getElementById('filter').addEventListener('change', (e) => setStatFilter(e.target.value));
document.getElementById('search').addEventListener('input', render);
document.getElementById('refresh').addEventListener('click', () => location.reload());

document.getElementById('tag-filter').addEventListener('click', (e) => {
const chip = e.target.closest('[data-tag-filter]');
if (!chip) return;
const tag = chip.dataset.tagFilter;
activeTag = (!tag || activeTag === tag)? null: tag;
render();
});

const list = document.getElementById('list');
list.addEventListener('click', async (e) => {
const deleteBtn = e.target.closest('[data-delete-store]');
if (deleteBtn) { await deleteStore(deleteBtn.dataset.deleteStore); return;}
const addBtn = e.target.closest('[data-add-tag]');
if (addBtn) {
const input = list.querySelector(`[data-tag-input="${CSS.escape(addBtn.dataset.addTag)}"]`);
await addTag(addBtn.dataset.addTag, input? input.value: '');
return;
}
const removeBtn = e.target.closest('[data-remove-tag]');
if (removeBtn) { await removeTag(removeBtn.dataset.group, removeBtn.dataset.removeTag); return;}
const tagName = e.target.closest('[data-tag-filter]');
if (tagName) {
const tag = tagName.dataset.tagFilter;
activeTag = activeTag === tag? null: tag;
render();
}
});
list.addEventListener('keydown', async (e) => {
if (e.key === 'Enter' && e.target.matches('[data-tag-input]')) {
e.preventDefault();
await addTag(e.target.dataset.tagInput, e.target.value);
}
});

document.getElementById('save-token').addEventListener('click', async () => {
const value = document.getElementById('gh-token').value.trim();
if (!value) { setSyncStatus('請先貼上 GitHub token。'); return;}
localStorage.setItem(TOKEN_KEY, value);
document.getElementById('gh-token').value = '';
renderLocalStateInfo();
await syncToGitHub('Sync product tags / removals from PWA');
});
document.getElementById('clear-token').addEventListener('click', () => {
localStorage.removeItem(TOKEN_KEY);
renderLocalStateInfo();
setSyncStatus('已清除呢部裝置上面嘅 GitHub token。');
});
document.getElementById('sync-now').addEventListener('click', () => syncToGitHub('Sync product tags / removals from PWA'));
document.getElementById('export-products').addEventListener('click', () => downloadJson('products.json', mergedProductsJson()));
document.getElementById('export-backup').addEventListener('click', () => downloadJson('price-monitor-local-backup.json', localState));
const importInput = document.getElementById('import-backup');
document.getElementById('import-backup-btn').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', async () => {
const file = importInput.files[0];
if (!file) return;
try {
const parsed = JSON.parse(await file.text());
localState = {
tagsByGroup: parsed.tagsByGroup || {},
removedIds: Array.isArray(parsed.removedIds)? parsed.removedIds: []
};
saveLocalState();
render();
setSyncStatus('已匯入本地備份（tag / 已隱藏商店）。');
} catch (err) {
setSyncStatus('匯入失敗：檔案唔係有效嘅備份 JSON。');
}
importInput.value = '';
});
document.getElementById('restore-removed').addEventListener('click', () => {
if (!localState.removedIds.length) { setSyncStatus('冇已隱藏嘅商店。'); return;}
if (!window.confirm('還原所有已隱藏商店？如果之前已經同步刪除去 GitHub，嗰啲商店唔會自動返嚟，要重新加入 products.json。')) return;
localState.removedIds = [];
saveLocalState();
render();
setSyncStatus('已還原本地隱藏嘅商店。');
});
}

/* ---------- 初始化 ---------- */

async function init() {
const statusEl = document.getElementById('status');
bindEvents();
try {
const [productsData, latestData, historyData] = await Promise.all([
loadJson('data/products.json').catch(() => ({ products: []})),
loadJson('data/latest.json'),
loadJson('data/history.json')
]);
productDefs = productsData.products || [];
latestList = latestData.products || [];
history = historyData.entries || [];
document.getElementById('updated').textContent =
latestData.generated_at? '最後更新：' + String(latestData.generated_at).slice(0, 16).replace('T', ' '): '未做第一次檢查';
statusEl.textContent = '';
render();
} catch (err) {
statusEl.textContent = '讀唔到資料檔：' + err.message + '。請確認 data/latest.json 同 data/history.json 已經上傳。';
document.getElementById('empty').style.display = 'block';
}
if ('serviceWorker' in navigator) {
navigator.serviceWorker.register('./sw.js').catch(() => {});
}
}

init();
