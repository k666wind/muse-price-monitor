const STOCK_LABEL = {
  in_stock: '有貨',
  out_of_stock: '冇貨',
  limited: '剩少量',
  unknown: '唔肯定'
};
const STOCK_CLASS = {
  in_stock: 'stock-in',
  out_of_stock: 'stock-out',
  limited: 'stock-low',
  unknown: 'stock-unknown'
};

let latest = [];
let history = [];
let charts = {};

function fmtPrice(value, currency) {
  if (value === null || value === undefined) return '—';
  const symbol = currency === 'GBP' ? '£' : currency === 'HKD' ? 'HK$' : currency === 'USD' ? '$' : '';
  return symbol + Number(value).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPct(value) {
  if (value === null || value === undefined || !isFinite(value)) return '';
  const sign = value <= 0 ? '' : '+';
  return sign + (value * 100).toFixed(1) + '%';
}

async function loadJson(path) {
  const res = await fetch(path + '?v=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error('讀唔到 ' + path);
  return res.json();
}

function historyFor(id) {
  return history
    .filter((e) => e.product_id === id && (e.unit_price ?? e.price) !== null && (e.unit_price ?? e.price) !== undefined)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function stockHistoryFor(id) {
  return history
    .filter((e) => e.product_id === id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function renderSummary() {
  const total = latest.length;
  const inStock = latest.filter((p) => p.stock_status === 'in_stock').length;
  const below = latest.filter(
    (p) => (p.unit_price ?? p.current_price) !== null && p.baseline_price && (p.unit_price ?? p.current_price) <= p.baseline_price
  ).length;
  const promo = latest.filter((p) => p.promo).length;
  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-instock').textContent = inStock;
  document.getElementById('stat-below').textContent = below;
  document.getElementById('stat-promo').textContent = promo;
}

function productCard(p) {
  const h = historyFor(p.product_id || p.id);
  const sh = stockHistoryFor(p.product_id || p.id);
  const id = p.product_id || p.id;
  const baseline = p.baseline_price;
  const current = p.unit_price ?? p.current_price;
  const listed = p.listed_price ?? p.current_price;
  const diff = current !== null && baseline ? (current - baseline) / baseline : null;
  const isBelow = current !== null && baseline && current <= baseline;
  const targetHit = p.target_price && current !== null && current <= p.target_price;
  const stockDots = sh.length
    ? sh.map((e) => `<span class="dot ${STOCK_CLASS[e.stock_status] || 'stock-unknown'}" title="${e.date}：${STOCK_LABEL[e.stock_status] || e.stock_status}"></span>`).join('')
    : '<span class="muted">未有存貨歷史</span>';
  const stockDates = sh.length ? `<span class="muted">${sh[0].date} → ${sh[sh.length - 1].date}</span>` : '';

  return `<article class="card" data-name="${(p.name || '').toLowerCase()}" data-below="${isBelow ? '1' : '0'}" data-stock="${p.stock_status || 'unknown'}">
    <div class="card-top">
      <div>
        <h2>${escapeHtml(p.name || id)}</h2>
        <p class="muted">${escapeHtml(p.store || '')}${p.variant ? ' · ' + escapeHtml(p.variant) : ''}</p>
      </div>
      <span class="badge ${STOCK_CLASS[p.stock_status] || 'stock-unknown'}">${STOCK_LABEL[p.stock_status] || '唔肯定'}</span>
    </div>
    <div class="price-row">
      <div><div class="label">單位價</div><div class="price">${fmtPrice(current, p.currency)}</div></div>
      <div><div class="label">標價（單件）</div><div class="baseline">${fmtPrice(listed, p.currency)}</div></div>
      <div><div class="label">對比 baseline</div><div class="diff ${isBelow ? 'good' : 'bad'}">${fmtPct(diff) || '—'}</div></div>
    </div>
    <div class="tags">
      ${isBelow ? '<span class="tag tag-below">平過 baseline（單位價）</span>' : ''}
      ${targetHit ? '<span class="tag tag-target">到目標價（單位價）</span>' : ''}
      ${p.promo ? `<span class="tag tag-promo">Promotion：${escapeHtml(p.promo_text || '')}${p.promo_quantity ? ` · 每件 ${fmtPrice(current, p.currency)}，要買 ${p.promo_quantity} 件` : ''}</span>` : ''}
      ${p.reminder_flag ? '<span class="tag">有提醒</span>' : '<span class="tag tag-off">冇提醒</span>'}
    </div>
    <div class="chart-wrap">
      ${h.length >= 2 ? `<canvas id="chart-${id}"></canvas>` : `<p class="muted">價錢走勢：需要至少 2 日紀錄，暫時得 ${h.length} 日。</p>`}
    </div>
    <div class="stock-history"><span class="label">存貨歷史</span><div class="dots">${stockDots}</div>${stockDates}</div>
    <div class="card-foot">
      <span class="muted">最後檢查：${p.checked_at ? escapeHtml(String(p.checked_at).slice(0, 16).replace('T', ' ')) : '—'}</span>
      ${p.url ? `<a href="${escapeHtml(p.url)}" target="_blank" rel="noopener">去商店 →</a>` : ''}
    </div>
  </article>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function drawCharts() {
  if (!window.Chart) return;
  Object.values(charts).forEach((c) => c.destroy());
  charts = {};
  latest.forEach((p) => {
    const id = p.product_id || p.id;
    const canvas = document.getElementById('chart-' + id);
    const h = historyFor(id);
    if (!canvas || h.length < 2) return;
    charts[id] = new Chart(canvas, {
      type: 'line',
      data: {
        labels: h.map((e) => e.date),
        datasets: [
          {
            label: '單位價',
            data: h.map((e) => e.unit_price ?? e.price),
            borderColor: '#38bdf8',
            backgroundColor: 'rgba(56,189,248,0.15)',
            fill: true,
            tension: 0.25,
            pointRadius: 3
          },
          {
            label: 'Baseline',
            data: h.map(() => p.baseline_price),
            borderColor: '#f59e0b',
            borderDash: [6, 4],
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#94a3b8', boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: '#94a3b8', maxTicksLimit: 6 } },
          y: { ticks: { color: '#94a3b8' } }
        }
      }
    });
  });
}

function applyFilter() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  const f = document.getElementById('filter').value;
  let shown = 0;
  document.querySelectorAll('.card').forEach((card) => {
    const nameOk = !q || card.dataset.name.includes(q);
    let filterOk = true;
    if (f === 'below') filterOk = card.dataset.below === '1';
    if (f === 'in_stock') filterOk = card.dataset.stock === 'in_stock';
    if (f === 'out_of_stock') filterOk = card.dataset.stock === 'out_of_stock';
    const ok = nameOk && filterOk;
    card.style.display = ok ? '' : 'none';
    if (ok) shown += 1;
  });
  document.getElementById('empty').style.display = shown ? 'none' : 'block';
}

async function init() {
  const statusEl = document.getElementById('status');
  try {
    const latestData = await loadJson('data/latest.json');
    const historyData = await loadJson('data/history.json');
    latest = latestData.products || [];
    history = historyData.entries || [];
    document.getElementById('updated').textContent =
      latestData.generated_at ? '最後更新：' + String(latestData.generated_at).slice(0, 16).replace('T', ' ') : '未做第一次檢查';
    statusEl.textContent = '';
    if (!latest.length) {
      document.getElementById('empty').style.display = 'block';
      document.getElementById('empty').innerHTML =
        '未有產品。請喺 <code>data/products.json</code> 加產品，等每日檢查跑完，呢度就會顯示價錢同走勢。';
    }
    document.getElementById('list').innerHTML = latest.map(productCard).join('');
    renderSummary();
    drawCharts();
  } catch (err) {
    statusEl.textContent = '讀唔到資料檔：' + err.message + '。請確認 data/latest.json 同 data/history.json 已經上傳。';
    document.getElementById('empty').style.display = 'block';
  }
  document.getElementById('search').addEventListener('input', applyFilter);
  document.getElementById('filter').addEventListener('change', applyFilter);
  document.getElementById('refresh').addEventListener('click', () => location.reload());
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
