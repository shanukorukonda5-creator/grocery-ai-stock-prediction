// ── Vasavi Kirana Store ─────────────────────────────────────────────
let itemsCache = [];
let editingId  = null;
let chatHistory = [];
let sidebarCollapsed = false;
const INR = v => '₹' + Number(v).toFixed(2);

// ── Date helpers ──────────────────────────────────────────────────────────────
function dateStr(d) { return d.toISOString().split('T')[0]; }
function today()    { return dateStr(new Date()); }
function yesterday(){ const d=new Date(); d.setDate(d.getDate()-1); return dateStr(d); }
function daysAgo(n) { const d=new Date(); d.setDate(d.getDate()-n); return dateStr(d); }
function parseQueryDate(q) {
  if (q.includes('yesterday'))  return { single: yesterday() };
  if (q.includes('today'))      return { single: today() };
  const m7  = q.match(/last\s+7\s+days?|past\s+week|this\s+week/);
  const m30  = q.match(/last\s+30\s+days?|this\s+month|past\s+month/);
  const mN   = q.match(/last\s+(\d+)\s+days?/);
  if (m7)  return { from: daysAgo(7),  to: today() };
  if (m30) return { from: daysAgo(30), to: today() };
  if (mN)  return { from: daysAgo(parseInt(mN[1])), to: today() };
  // specific date like "2026-03-30" or "30 march"
  const iso = q.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso) return { single: iso[1] };
  return { single: today() };
}
function filterByDate(arr, range) {
  if (range.single) return arr.filter(s => s.date === range.single);
  return arr.filter(s => s.date >= range.from && s.date <= range.to);
}

// ── Sidebar ───────────────────────────────────────────────────────────────────
function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  const mc = document.getElementById('mainContent');
  if (window.innerWidth <= 768) {
    sb.classList.toggle('mobile-open');
  } else {
    sidebarCollapsed = !sidebarCollapsed;
    sb.classList.toggle('collapsed', sidebarCollapsed);
    mc.classList.toggle('expanded', sidebarCollapsed);
  }
}

// ── Page Navigation ───────────────────────────────────────────────────────────
const pageTitles = { dashboard:'Dashboard', stock:'Log Stock', sales:'Record Sale', buy:'Buy for Store', history:'Activity Log', bill:'Day Bill', prices:'Price Manager', ai:'AI Agent' };

function switchPage(name) {
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === name));
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById('page-' + name);
  if (target) target.classList.add('active');
  document.getElementById('topbarTitle').textContent = pageTitles[name] || name;
  if (name === 'dashboard') renderDashboard();
  if (name === 'stock')     renderItemsList();
  if (name === 'sales')     renderSaleForm();
  if (name === 'buy')       { renderReorder(); renderCustomBuyDropdown(); }
  if (name === 'history')   loadHistory();
  if (name === 'bill')      { setTodayDate('billDate'); loadBill('sales'); }
  if (window.innerWidth <= 768) document.getElementById('sidebar').classList.remove('mobile-open');
}

document.querySelectorAll('.nav-item').forEach(n => n.addEventListener('click', () => switchPage(n.dataset.page)));

// ── API ───────────────────────────────────────────────────────────────────────
async function api(url, method='GET', body=null) {
  const opts = { method, headers:{'Content-Type':'application/json'} };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  return res.json();
}
async function loadItems() { itemsCache = await api('/api/items'); return itemsCache; }

// ── AI Prediction ─────────────────────────────────────────────────────────────
function analyze(item) {
  const daysLeft = item.dailySales > 0 ? item.currentStock / item.dailySales : 999;
  const buf = item.leadTime + 1;
  let status, label, urgency;
  if (daysLeft <= item.leadTime)    { status='critical'; label='🔴 Out Soon';     urgency=3; }
  else if (daysLeft <= buf * 2)     { status='low';      label='🟡 Running Low';  urgency=2; }
  else                              { status='ok';       label='🟢 Well Stocked'; urgency=1; }
  const reorderQty  = Math.max(0, Math.ceil(item.dailySales * (14 + buf) - item.currentStock));
  const reorderCost = reorderQty * (item.unitPrice || 0);
  return { ...item, daysLeft: Math.round(daysLeft*10)/10, status, label, urgency, reorderQty, reorderCost };
}
function insight(a) {
  if (a.status==='critical') return '⚡ Runs out in ~'+a.daysLeft+'d — before '+a.leadTime+'d restock. Order '+a.reorderQty+' units NOW.';
  if (a.status==='low')      return '📊 ~'+a.daysLeft+' days left. Order '+a.reorderQty+' units soon.';
  return '✅ ~'+a.daysLeft+' days of stock. Reorder below '+Math.ceil(a.dailySales*(a.leadTime+2))+' units.';
}

// ── Custom Dropdowns ──────────────────────────────────────────────────────────
function initCustomSelects() {
  document.querySelectorAll('.custom-select').forEach(function(cs) {
    const sel = cs.querySelector('.cs-selected');
    const dd  = cs.querySelector('.cs-dropdown');
    if (!sel || !dd) return;
    sel.addEventListener('click', function(e) {
      e.stopPropagation();
      const open = cs.classList.contains('open');
      document.querySelectorAll('.custom-select.open').forEach(o => o.classList.remove('open'));
      if (!open) cs.classList.add('open');
    });
    dd.querySelectorAll('.cs-option').forEach(function(opt) {
      opt.addEventListener('click', function(e) {
        e.stopPropagation();
        cs.querySelector('.cs-text').innerHTML = opt.innerHTML;
        const map = { categorySelect:'category', priceTypeSelect:'priceIncreaseType', priceApplySelect:'priceApplyTo' };
        const hid = document.getElementById(map[cs.id] || cs.id.replace('Select',''));
        if (hid) { hid.value = opt.dataset.value; hid.dispatchEvent(new Event('change')); }
        cs.classList.remove('open');
        dd.querySelectorAll('.cs-option').forEach(o => o.classList.remove('active'));
        opt.classList.add('active');
      });
    });
  });
  document.addEventListener('click', () => document.querySelectorAll('.custom-select.open').forEach(o => o.classList.remove('open')));
}

function buildItemDropdown(ddEl, hidEl, items, onSelect) {
  ddEl.innerHTML = items.map(i => '<div class="cs-option" data-value="'+i.id+'" data-price="'+(i.unitPrice||0)+'"><span class="cs-item-name">'+i.name+'</span><span class="cs-item-meta">'+i.currentStock+' left · '+INR(i.unitPrice||0)+'</span></div>').join('');
  ddEl.querySelectorAll('.cs-option').forEach(function(opt) {
    opt.addEventListener('click', function(e) {
      e.stopPropagation();
      const cs = opt.closest('.custom-select');
      cs.querySelector('.cs-text').textContent = opt.querySelector('.cs-item-name').textContent;
      hidEl.value = opt.dataset.value;
      cs.classList.remove('open');
      ddEl.querySelectorAll('.cs-option').forEach(o => o.classList.remove('active'));
      opt.classList.add('active');
      if (onSelect) onSelect(opt);
    });
  });
}

// ── Product image (emoji) ─────────────────────────────────────────────────────
function productEmoji(name, category) {
  const n = name.toLowerCase();
  const map = {
    milk:'🥛', bread:'🍞', egg:'🥚', eggs:'🥚', rice:'🍚', wheat:'🌾', sugar:'🍬',
    salt:'🧂', oil:'🫙', butter:'🧈', cheese:'🧀', curd:'🥛', paneer:'🧀',
    potato:'🥔', tomato:'🍅', onion:'🧅', garlic:'🧄', carrot:'🥕', spinach:'🥬',
    banana:'🍌', apple:'🍎', mango:'🥭', orange:'🍊', lemon:'🍋', grapes:'🍇',
    chicken:'🍗', mutton:'🥩', fish:'🐟', prawn:'🦐',
    water:'💧', juice:'🧃', cola:'🥤', soda:'🥤', tea:'🍵', coffee:'☕',
    chips:'🍟', biscuit:'🍪', chocolate:'🍫', candy:'🍬', snack:'🍿',
    soap:'🧼', shampoo:'🧴', toothpaste:'🪥', detergent:'🧹', tissue:'🧻',
    pen:'🖊️', pencil:'✏️', notebook:'📓', book:'📚', paper:'📄', stapler:'🖇️',
    eraser:'🧹', ruler:'📏', scissors:'✂️', marker:'🖊️', ink:'🖊️', file:'📁',
    ice:'🧊', frozen:'🧊', flour:'🌾', dal:'🫘', lentil:'🫘', bean:'🫘',
    noodle:'🍜', pasta:'🍝', sauce:'🫙', pickle:'🥒', jam:'🍯', honey:'🍯',
  };
  for (const [key, emoji] of Object.entries(map)) {
    if (n.includes(key)) return emoji;
  }
  const catMap = {
    Dairy:'🥛', Bakery:'🍞', Produce:'🥦', Meat:'🥩', Beverages:'🧃',
    Snacks:'🍿', Frozen:'🧊', Household:'🧹', Stationary:'📝', Other:'📦'
  };
  return catMap[category] || '📦';
}

async function addOrUpdateItem() {
  const name=document.getElementById('itemName').value.trim();
  const currentStock=parseFloat(document.getElementById('currentStock').value);
  const dailySales=parseFloat(document.getElementById('dailySales').value);
  const unitPrice=parseFloat(document.getElementById('unitPrice').value)||0;
  const category=document.getElementById('category').value;
  const leadTime=parseInt(document.getElementById('leadTime').value)||2;
  if (!name||isNaN(currentStock)||isNaN(dailySales)||dailySales<=0) { showToast('⚠️ Fill all required fields','warning'); return; }
  const payload={name,currentStock,dailySales,unitPrice,category,leadTime};
  if (editingId) {
    const res=await api('/api/items/'+editingId,'PUT',payload);
    if (res.error) { showToast('⚠️ '+res.error,'warning'); return; }
    editingId=null; document.getElementById('addBtn').innerHTML='<i class="fas fa-magic"></i> Analyze & Save Item';
  } else {
    const res=await api('/api/items','POST',payload);
    if (res.error) { showToast('⚠️ '+res.error,'warning'); return; }
  }
  clearForm(); await loadItems(); renderItemsList(); updateHeaderStats(); showToast('✅ "'+name+'" saved');
}
function clearForm() {
  ['itemName','currentStock','dailySales','unitPrice'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('leadTime').value='2';
}
function editItem(id) {
  const item=itemsCache.find(i=>i.id===id); if (!item) return;
  editingId=id;
  document.getElementById('itemName').value=item.name;
  document.getElementById('currentStock').value=item.currentStock;
  document.getElementById('dailySales').value=item.dailySales;
  document.getElementById('unitPrice').value=item.unitPrice||'';
  document.getElementById('category').value=item.category;
  document.getElementById('leadTime').value=item.leadTime;
  document.getElementById('addBtn').innerHTML='<i class="fas fa-save"></i> Update Item';
  switchPage('stock'); showToast('✏️ Editing "'+item.name+'"');
}
async function deleteItem(id) {
  if (!confirm('Delete this item?')) return;
  await api('/api/items/'+id,'DELETE');
  await loadItems(); renderItemsList(); renderDashboard(); updateHeaderStats(); showToast('🗑️ Item removed');
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
function renderDashboard() {
  const items=itemsCache.map(analyze).sort((a,b)=>b.urgency-a.urgency);
  const container=document.getElementById('stockCards');
  const banner=document.getElementById('alertBanner');
  if (!items.length) {
    container.innerHTML='<div class="empty-state"><div class="empty-icon"><i class="fas fa-seedling"></i></div><h3>No items yet</h3><p>Go to Log Stock to add your first item</p><button class="btn-primary" onclick="switchPage(\'stock\')">Add Item <i class="fas fa-arrow-right"></i></button></div>';
    banner.style.display='none'; return;
  }
  const critical=items.filter(i=>i.status==='critical');
  banner.style.display=critical.length?'block':'none';
  if (critical.length) banner.innerHTML='<i class="fas fa-exclamation-circle"></i> <strong>Urgent:</strong> '+critical.map(i=>i.name).join(', ')+' will run out before restock!';
  container.innerHTML=items.map(function(item) {
    const pct=Math.min(100,Math.round((item.currentStock/(item.dailySales*14))*100));
    return '<div class="stock-card status-'+item.status+'">'+
      '<div class="card-header">'+
        '<div class="card-header-left">'+
          '<div class="product-img">'+productEmoji(item.name, item.category)+'</div>'+
          '<div><div class="card-name">'+item.name+'</div><div class="card-category">'+item.category+'</div></div>'+
        '</div>'+
        '<div class="card-actions"><button class="btn-icon" onclick="editItem(\''+item.id+'\')"><i class="fas fa-pen"></i></button><button class="btn-icon delete" onclick="deleteItem(\''+item.id+'\')"><i class="fas fa-trash"></i></button></div>'+
      '</div>'+
      '<span class="status-badge '+item.status+'"><i class="fas fa-circle"></i> '+item.label+'</span>'+
      '<div class="progress-wrap"><div class="progress-label"><span>Stock</span><span>'+item.currentStock+' units</span></div><div class="progress-bar"><div class="progress-fill fill-'+item.status+'" style="width:'+pct+'%"></div></div></div>'+
      '<div class="card-stats">'+
        '<div class="card-stat"><div class="card-stat-label"><i class="fas fa-clock"></i> Days Left</div><div class="card-stat-value">'+(item.daysLeft===999?'∞':item.daysLeft+'d')+'</div></div>'+
        '<div class="card-stat"><div class="card-stat-label"><i class="fas fa-chart-line"></i> Daily Sales</div><div class="card-stat-value">'+item.dailySales+'/day</div></div>'+
        '<div class="card-stat"><div class="card-stat-label"><i class="fas fa-shopping-cart"></i> Reorder Qty</div><div class="card-stat-value">'+(item.reorderQty||'—')+'</div></div>'+
        '<div class="card-stat"><div class="card-stat-label"><i class="fas fa-rupee-sign"></i> Reorder Cost</div><div class="card-stat-value">'+(item.reorderCost>0?INR(item.reorderCost):'—')+'</div></div>'+
      '</div>'+
      '<div class="ai-insight"><i class="fas fa-brain"></i><span>'+insight(item)+'</span></div>'+
    '</div>';
  }).join('');
}

// ── Items List ────────────────────────────────────────────────────────────────
function renderItemsList() {
  const items=itemsCache.map(analyze);
  const el=document.getElementById('itemsList');
  if (!items.length) { el.innerHTML='<p style="color:var(--text-muted);text-align:center;padding:1rem">No items yet.</p>'; return; }
  el.innerHTML=items.map(function(item) {
    return '<div class="item-row"><div style="display:flex;align-items:center;gap:0.75rem"><div class="product-img-sm">'+productEmoji(item.name,item.category)+'</div><div><div class="item-row-name">'+item.name+' <span class="status-badge '+item.status+'" style="font-size:0.68rem;padding:0.2rem 0.5rem;margin-left:0.4rem">'+item.label+'</span></div><div class="item-row-meta">'+item.category+' · '+item.currentStock+' units · '+item.dailySales+'/day · '+(item.daysLeft===999?'∞':item.daysLeft+'d')+' left · '+INR(item.unitPrice||0)+'</div></div></div>'+
    '<div class="item-row-actions"><button class="btn-icon" onclick="editItem(\''+item.id+'\')"><i class="fas fa-pen"></i></button><button class="btn-icon delete" onclick="deleteItem(\''+item.id+'\')"><i class="fas fa-trash"></i></button></div></div>';
  }).join('');
}

// ── Sale Form ─────────────────────────────────────────────────────────────────
function renderSaleForm() {
  const dd=document.getElementById('saleItemDropdown'), hid=document.getElementById('saleItem');
  if (!dd) return;
  buildItemDropdown(dd, hid, itemsCache, function(opt) { document.getElementById('salePrice').value=opt.dataset.price||0; updateSalePreview(); });
  const cs=document.getElementById('saleItemSelect'); if (cs) cs.querySelector('.cs-text').textContent='— choose item —';
  hid.value=''; updateSalePreview();
}
function updateSalePreview() {
  const qty=parseFloat(document.getElementById('saleQty').value)||0;
  const price=parseFloat(document.getElementById('salePrice').value)||0;
  document.getElementById('salePreview').innerHTML=qty>0?'<div class="preview-box"><i class="fas fa-calculator"></i> '+qty+' × '+INR(price)+' = <strong>'+INR(qty*price)+'</strong></div>':'';
}
async function recordSale() {
  const item_id=document.getElementById('saleItem').value;
  const qty=parseFloat(document.getElementById('saleQty').value);
  const price=parseFloat(document.getElementById('salePrice').value)||0;
  if (!item_id) { showToast('⚠️ Select an item','warning'); return; }
  if (!qty||qty<=0) { showToast('⚠️ Enter valid quantity','warning'); return; }
  const res=await api('/api/sales','POST',{item_id,qty,unit_price:price});
  if (res.error) { showToast('⚠️ '+res.error,'warning'); return; }
  await loadItems(); renderSaleForm(); updateHeaderStats(); showToast('✅ Sale recorded — '+INR(res.total));
  document.getElementById('saleQty').value=1;
}

// ── Buy for Store ─────────────────────────────────────────────────────────────
let purchaseCart=[];
function renderReorder() {
  const items=itemsCache.map(analyze).filter(i=>i.reorderQty>0).sort((a,b)=>b.urgency-a.urgency);
  const el=document.getElementById('reorderList');
  if (!items.length) { el.innerHTML='<div class="empty-reorder"><i class="fas fa-check-circle"></i><h3>All stocked up!</h3><p>Use custom section below to add manually.</p></div>'; renderPurchaseCart(); return; }
  let html='<div class="reorder-summary"><span><i class="fas fa-robot" style="color:var(--primary)"></i> AI suggests '+items.length+' item(s)</span><span style="color:var(--text-muted);font-size:0.8rem">Check items to buy</span></div>';
  items.forEach(function(item) {
    const inCart=purchaseCart.find(c=>c.item_id===item.id);
    html+='<div class="reorder-card '+(item.status==='critical'?'urgent':'soon')+'" id="rc_'+item.id+'">'+
      '<label class="buy-check-label"><input type="checkbox" class="buy-check" data-id="'+item.id+'" data-name="'+item.name+'" data-qty="'+item.reorderQty+'" data-cost="'+(item.unitPrice||0)+'" onchange="onBuyCheck(this)" '+(inCart?'checked':'')+'/><span class="buy-check-box"></span></label>'+
      '<div class="reorder-info"><h3>'+item.name+' <span class="status-badge '+item.status+'" style="font-size:0.68rem">'+item.label+'</span></h3><p>'+item.category+' · '+(item.daysLeft===999?'∞':item.daysLeft+'d')+' left · '+item.dailySales+'/day</p></div>'+
      '<div style="display:flex;flex-direction:column;gap:0.4rem;align-items:flex-end">'+
        '<div class="reorder-qty"><div class="qty-num">'+item.reorderQty+'</div><div class="qty-label">suggested</div></div>'+
        '<div style="display:flex;gap:0.4rem;align-items:center">'+
          '<label style="font-size:0.73rem;color:var(--text-muted)">Buy:</label>'+
          '<input type="number" id="bqty_'+item.id+'" value="'+item.reorderQty+'" min="1" style="width:65px;padding:0.3rem 0.5rem;background:var(--surface2);border:1px solid rgba(255,255,255,0.15);border-radius:6px;color:var(--text);font-size:0.83rem" onchange="updateCartQty(\''+item.id+'\',this.value)"/>'+
          '<label style="font-size:0.73rem;color:var(--text-muted)">₹:</label>'+
          '<input type="number" id="bcost_'+item.id+'" value="'+(item.unitPrice||0)+'" min="0" step="0.01" style="width:75px;padding:0.3rem 0.5rem;background:var(--surface2);border:1px solid rgba(255,255,255,0.15);border-radius:6px;color:var(--text);font-size:0.83rem" onchange="updateCartCost(\''+item.id+'\',this.value)"/>'+
        '</div>'+
      '</div>'+
    '</div>';
  });
  el.innerHTML=html; renderPurchaseCart();
}
function onBuyCheck(cb) {
  const id=cb.dataset.id, name=cb.dataset.name;
  const qty=parseFloat(document.getElementById('bqty_'+id).value)||parseFloat(cb.dataset.qty);
  const cost=parseFloat(document.getElementById('bcost_'+id).value)||parseFloat(cb.dataset.cost);
  if (cb.checked) { if (!purchaseCart.find(c=>c.item_id===id)) purchaseCart.push({item_id:id,item_name:name,qty,cost_per_unit:cost}); }
  else { purchaseCart=purchaseCart.filter(c=>c.item_id!==id); }
  renderPurchaseCart();
}
function updateCartQty(id,val) { const e=purchaseCart.find(c=>c.item_id===id); if(e){e.qty=parseFloat(val)||1;renderPurchaseCart();} }
function updateCartCost(id,val) { const e=purchaseCart.find(c=>c.item_id===id); if(e){e.cost_per_unit=parseFloat(val)||0;renderPurchaseCart();} }
function selectAllBuy() { document.querySelectorAll('.buy-check').forEach(cb=>{cb.checked=true;onBuyCheck(cb);}); }
function clearAllBuy()  { purchaseCart=[]; document.querySelectorAll('.buy-check').forEach(cb=>cb.checked=false); renderPurchaseCart(); }
function renderCustomBuyDropdown() {
  const dd=document.getElementById('customBuyItemDropdown'), hid=document.getElementById('customBuyItem');
  if (!dd) return;
  buildItemDropdown(dd, hid, itemsCache, null);
  const cs=document.getElementById('customBuyItemSelect'); if(cs) cs.querySelector('.cs-text').textContent='— choose item —';
  hid.value='';
}
function addCustomBuy() {
  const hid=document.getElementById('customBuyItem'), id=hid.value;
  const cs=document.getElementById('customBuyItemSelect');
  const name=cs?cs.querySelector('.cs-text').textContent:'';
  const qty=parseFloat(document.getElementById('customBuyQty').value)||1;
  const cost=parseFloat(document.getElementById('customBuyCost').value)||0;
  if (!id||name==='— choose item —') { showToast('⚠️ Select an item','warning'); return; }
  const ex=purchaseCart.find(c=>c.item_id===id);
  if (ex) ex.qty+=qty; else purchaseCart.push({item_id:id,item_name:name,qty,cost_per_unit:cost});
  renderPurchaseCart(); showToast('✅ Added '+name+' to cart');
}
function removeFromCart(id) { purchaseCart=purchaseCart.filter(c=>c.item_id!==id); const cb=document.querySelector('.buy-check[data-id="'+id+'"]'); if(cb) cb.checked=false; renderPurchaseCart(); }
function renderPurchaseCart() {
  const el=document.getElementById('purchaseCart'); if(!el) return;
  if (!purchaseCart.length) { el.innerHTML='<div class="empty-log" style="padding:1.5rem"><i class="fas fa-shopping-basket"></i><p>Cart is empty. Check items above or add custom ones.</p></div>'; return; }
  const grand=purchaseCart.reduce((s,c)=>s+c.qty*c.cost_per_unit,0);
  let html='<div class="purchase-cart-table">';
  purchaseCart.forEach(function(c) {
    html+='<div class="cart-row"><div class="cart-name">'+c.item_name+'</div><div class="cart-controls">'+
      '<label style="font-size:0.73rem;color:var(--text-muted)">Qty:</label><input type="number" value="'+c.qty+'" min="1" style="width:60px;padding:0.3rem 0.5rem;background:var(--surface2);border:1px solid rgba(255,255,255,0.15);border-radius:6px;color:var(--text);font-size:0.83rem" onchange="updateCartQty(\''+c.item_id+'\',this.value)"/>'+
      '<label style="font-size:0.73rem;color:var(--text-muted)">₹:</label><input type="number" value="'+c.cost_per_unit+'" min="0" step="0.01" style="width:75px;padding:0.3rem 0.5rem;background:var(--surface2);border:1px solid rgba(255,255,255,0.15);border-radius:6px;color:var(--text);font-size:0.83rem" onchange="updateCartCost(\''+c.item_id+'\',this.value)"/>'+
      '<span style="color:var(--success);font-weight:700;min-width:75px;text-align:right">'+INR(c.qty*c.cost_per_unit)+'</span>'+
      '<button class="btn-icon delete" onclick="removeFromCart(\''+c.item_id+'\')"><i class="fas fa-times"></i></button>'+
    '</div></div>';
  });
  html+='<div class="cart-total"><span>'+purchaseCart.length+' item(s)</span><span class="bill-total">Total: '+INR(grand)+'</span></div></div>';
  el.innerHTML=html;
}
async function confirmPurchase() {
  if (!purchaseCart.length) { showToast('⚠️ Cart is empty','warning'); return; }
  const res=await api('/api/purchases','POST',purchaseCart);
  if (!res.success) { showToast('⚠️ Purchase failed','warning'); return; }
  showToast('✅ Purchase confirmed! Total: '+INR(res.grand_total));
  purchaseCart=[]; await loadItems(); renderReorder(); renderCustomBuyDropdown(); updateHeaderStats();
}

// ── History ───────────────────────────────────────────────────────────────────
async function loadHistory() {
  const date=document.getElementById('historyDate').value;
  const logs=await api(date?'/api/logs?date='+date:'/api/logs');
  const el=document.getElementById('logStack');
  if (!logs.length) { el.innerHTML='<div class="empty-log"><i class="fas fa-inbox"></i><p>No activity found</p></div>'; return; }
  const meta={ ADD:{icon:'fa-plus-circle',color:'#43e97b',label:'Added'}, UPDATE:{icon:'fa-pen',color:'#1e90ff',label:'Updated'}, DELETE:{icon:'fa-trash',color:'#ff4757',label:'Deleted'}, SALE:{icon:'fa-cash-register',color:'#f9ca24',label:'Sale'}, RESTOCK:{icon:'fa-truck',color:'#6c63ff',label:'Restock'} };
  el.innerHTML=logs.map(function(log,idx) {
    const m=meta[log.action]||{icon:'fa-circle',color:'#aaa',label:log.action};
    return '<div class="log-entry" style="animation-delay:'+(idx*0.04)+'s">'+
      '<div class="log-icon" style="background:'+m.color+'22;color:'+m.color+'"><i class="fas '+m.icon+'"></i></div>'+
      '<div class="log-body"><div class="log-detail">'+log.detail+'</div>'+
      '<div class="log-meta"><span class="log-badge" style="background:'+m.color+'22;color:'+m.color+'">'+m.label+'</span>'+(log.item?'<span>'+log.item+'</span>':'')+(log.amount>0?'<span style="color:var(--success)">'+INR(log.amount)+'</span>':'')+'</div></div>'+
      '<div class="log-time">'+log.timestamp.replace('T',' ')+'</div></div>';
  }).join('');
}
function clearHistoryFilter() { document.getElementById('historyDate').value=''; loadHistory(); }

// ── Day Bill ──────────────────────────────────────────────────────────────────
function setTodayDate(id) { const el=document.getElementById(id); if(!el.value) el.value=today(); }
async function loadBill(type) {
  setTodayDate('billDate');
  const date=document.getElementById('billDate').value;
  const el=document.getElementById('billContent'), lbl=document.getElementById('billTypeLabel');
  const isSales=(type!=='purchases');
  const btnS=document.getElementById('btnSalesBill'), btnP=document.getElementById('btnPurchaseBill');
  btnS.classList.toggle('bill-btn-sales-active',isSales); btnS.classList.toggle('bill-btn-inactive',!isSales);
  btnP.classList.toggle('bill-btn-purchase-active',!isSales); btnP.classList.toggle('bill-btn-inactive',isSales);
  lbl.innerHTML=isSales?'<i class="fas fa-cash-register" style="color:var(--success)"></i> <strong>Sales Bill</strong> for '+date:'<i class="fas fa-truck" style="color:var(--primary)"></i> <strong>Purchase Bill</strong> for '+date;
  if (isSales) {
    const bill=await api('/api/bill?date='+date);
    if (!bill.sales||!bill.sales.length) { el.innerHTML='<div class="empty-log"><i class="fas fa-receipt"></i><p>No sales for '+date+'</p></div>'; return; }
    el.innerHTML='<div class="bill-card" id="billPrintable"><div class="bill-header-sales"><div class="bill-logo"><i class="fas fa-store"></i> Vasavi Kirana Store</div><div class="bill-date">📅 '+date+'</div><div class="bill-title">🧾 Sales Bill</div></div>'+
      '<table class="bill-table"><thead><tr><th>Item</th><th>Category</th><th>Qty</th><th>Unit Price</th><th>Total</th><th>Time</th></tr></thead><tbody>'+
      bill.sales.map(s=>'<tr><td>'+s.item_name+'</td><td>'+s.category+'</td><td>'+s.qty+'</td><td>'+INR(s.unit_price)+'</td><td>'+INR(s.total)+'</td><td>'+s.timestamp.replace('T',' ')+'</td></tr>').join('')+
      '</tbody></table><div class="bill-footer"><div class="bill-summary"><span>'+bill.sales.length+' transactions</span><span class="bill-total">Grand Total: '+INR(bill.grand_total)+'</span></div></div></div>';
  } else {
    const bill=await api('/api/purchase-bill?date='+date);
    if (!bill.purchases||!bill.purchases.length) { el.innerHTML='<div class="empty-log"><i class="fas fa-truck"></i><p>No purchases for '+date+'</p></div>'; return; }
    el.innerHTML='<div class="bill-card" id="billPrintable"><div class="bill-header-purchase"><div class="bill-logo"><i class="fas fa-store"></i> Vasavi Kirana Store</div><div class="bill-date">📅 '+date+'</div><div class="bill-title">🛒 Purchase Bill</div></div>'+
      '<table class="bill-table"><thead><tr><th>Item</th><th>Category</th><th>Qty</th><th>Cost/Unit</th><th>Total</th><th>Time</th></tr></thead><tbody>'+
      bill.purchases.map(p=>'<tr><td>'+p.item_name+'</td><td>'+p.category+'</td><td>'+p.qty+'</td><td>'+INR(p.cost_per_unit)+'</td><td>'+INR(p.total)+'</td><td>'+p.timestamp.replace('T',' ')+'</td></tr>').join('')+
      '</tbody></table><div class="bill-footer"><div class="bill-summary"><span>'+bill.purchases.length+' entries</span><span class="bill-total">Total Spent: '+INR(bill.grand_total)+'</span></div></div></div>';
  }
}
function printBill() {
  const content=document.getElementById('billPrintable');
  if (!content) { showToast('⚠️ Load a bill first','warning'); return; }
  const win=window.open('','_blank','width=960,height=750');
  win.document.write('<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Vasavi Kirana Store Bill</title><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet"/><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:Inter,sans-serif;background:#0f0e17;color:#fffffe;padding:30px;-webkit-print-color-adjust:exact;print-color-adjust:exact}.bill-card{border-radius:16px;overflow:hidden}.bill-header-sales{padding:24px;text-align:center;background:linear-gradient(135deg,#43e97b,#38ef7d);color:#111}.bill-header-purchase{padding:24px;text-align:center;background:linear-gradient(135deg,#6c63ff,#ff6584);color:#fff}.bill-logo{font-size:1.5rem;font-weight:800;margin-bottom:4px}.bill-date{font-size:0.85rem;opacity:0.85}.bill-title{display:inline-block;margin-top:10px;font-size:0.9rem;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;padding:5px 18px;border-radius:50px;background:rgba(0,0,0,0.2);border:2px solid rgba(255,255,255,0.5)}table{width:100%;border-collapse:collapse;background:#1a1a2e}thead tr{background:rgba(108,99,255,0.25)}th{padding:11px 14px;text-align:left;font-size:0.8rem;font-weight:700;color:rgba(255,255,255,0.7);border-bottom:2px solid rgba(255,255,255,0.1)}td{padding:10px 14px;font-size:0.86rem;border-bottom:1px solid rgba(255,255,255,0.07);color:#fffffe}tr:nth-child(even) td{background:rgba(255,255,255,0.03)}.bill-footer{background:#1a1a2e;padding:16px 20px;border-top:2px solid rgba(255,255,255,0.1)}.bill-summary{display:flex;justify-content:space-between;align-items:center}.bill-summary span{font-size:0.85rem;color:rgba(255,255,255,0.55)}.bill-total{font-size:1.4rem;font-weight:800;color:#43e97b}</style></head><body>'+content.outerHTML+'</body></html>');
  win.document.close(); win.focus(); setTimeout(()=>win.print(), 500);
}

// ── Price Manager ─────────────────────────────────────────────────────────────
function getAffectedItems() {
  const type=document.getElementById('priceIncreaseType').value;
  const value=parseFloat(document.getElementById('priceIncreaseValue').value)||0;
  const applyTo=document.getElementById('priceApplyTo').value;
  const items=applyTo==='all'?itemsCache:itemsCache.filter(i=>i.category===applyTo);
  return items.map(function(item) {
    const old_price=item.unitPrice||0;
    const new_price=type==='percent'?Math.round(old_price*(1+value/100)*100)/100:Math.round((old_price+value)*100)/100;
    return {...item,old_price,new_price};
  });
}
function previewPriceIncrease() {
  const value=parseFloat(document.getElementById('priceIncreaseValue').value);
  if (!value||value<=0) { showToast('⚠️ Enter a value > 0','warning'); return; }
  const affected=getAffectedItems();
  const el=document.getElementById('pricePreview');
  if (!affected.length) { el.innerHTML='<p style="color:var(--text-muted);padding:0.5rem">No items match.</p>'; return; }
  el.innerHTML='<div class="price-preview-table"><div class="price-preview-header"><span>Item</span><span>Category</span><span>Old</span><span>New</span><span>Change</span></div>'+
    affected.map(function(item) {
      return '<div class="price-preview-row"><span class="pp-name">'+item.name+'</span><span class="pp-cat">'+item.category+'</span><span class="pp-old">'+INR(item.old_price)+'</span><span class="pp-new">'+INR(item.new_price)+'</span><span class="pp-diff">+'+INR(item.new_price-item.old_price)+'</span></div>';
    }).join('')+
    '<div class="price-preview-footer">'+affected.length+' item(s) will be updated</div></div>';
}
async function applyPriceIncrease() {
  const value=parseFloat(document.getElementById('priceIncreaseValue').value);
  if (!value||value<=0) { showToast('⚠️ Enter a value > 0','warning'); return; }
  const type=document.getElementById('priceIncreaseType').value;
  const applyTo=document.getElementById('priceApplyTo').value;
  if (!confirm('Apply price increase to '+(applyTo==='all'?'ALL products':applyTo+' category')+'?')) return;
  const res=await api('/api/items/bulk-price','POST',{type,value,apply_to:applyTo});
  if (!res.success) { showToast('⚠️ Failed','warning'); return; }
  await loadItems(); renderItemsList(); document.getElementById('pricePreview').innerHTML=''; document.getElementById('priceIncreaseValue').value='';
  showToast('✅ Prices updated for '+res.updated.length+' item(s)');
}

// ── Notifications ─────────────────────────────────────────────────────────────
let lastNotifIds=new Set();
async function requestNotifPermission() { if ('Notification' in window && Notification.permission==='default') await Notification.requestPermission(); }
function checkStockAlerts() {
  const items=itemsCache.map(analyze);
  const alerts=items.filter(i=>i.status==='critical'||i.status==='low');
  const badge=document.getElementById('notifBadge'), bell=document.getElementById('notifBell'), list=document.getElementById('notifList');
  if (alerts.length) { badge.style.display='flex'; badge.textContent=alerts.length; bell.classList.add('bell-ring'); setTimeout(()=>bell.classList.remove('bell-ring'),1000); }
  else badge.style.display='none';
  if (!alerts.length) { list.innerHTML='<div class="notif-empty"><i class="fas fa-check-circle"></i> All items well stocked</div>'; }
  else {
    list.innerHTML=alerts.map(function(item) {
      return '<div class="notif-item '+item.status+'"><div class="notif-icon">'+(item.status==='critical'?'🔴':'🟡')+'</div><div class="notif-body"><div class="notif-name">'+item.name+'</div><div class="notif-msg">'+(item.status==='critical'?'Runs out in ~'+item.daysLeft+'d — order '+item.reorderQty+' units NOW':'~'+item.daysLeft+'d left — consider ordering '+item.reorderQty+' units')+'</div></div><button class="btn-icon" onclick="switchPage(\'stock\');editItem(\''+item.id+'\')"><i class="fas fa-pen"></i></button></div>';
    }).join('');
  }
  alerts.filter(i=>i.status==='critical').forEach(function(item) {
    if (!lastNotifIds.has(item.id)&&Notification.permission==='granted') new Notification('⚠️ Vasavi Kirana Store Stock Alert',{body:item.name+' runs out in ~'+item.daysLeft+' day(s)! Order '+item.reorderQty+' units.'});
  });
  lastNotifIds=new Set(alerts.filter(i=>i.status==='critical').map(i=>i.id));
}
function toggleNotifPanel() {
  const panel=document.getElementById('notifPanel');
  const isOpen=panel.style.display!=='none';
  panel.style.display=isOpen?'none':'block';
  if (!isOpen) document.getElementById('notifBadge').style.display='none';
}
document.addEventListener('click',function(e) {
  const panel=document.getElementById('notifPanel'), bell=document.getElementById('notifBell');
  if (panel&&!panel.contains(e.target)&&bell&&!bell.contains(e.target)) panel.style.display='none';
});

// ── Header Stats ──────────────────────────────────────────────────────────────
async function updateHeaderStats() {
  const items=itemsCache.map(analyze);
  const crit=items.filter(i=>i.status==='critical'), low=items.filter(i=>i.status==='low');
  document.querySelector('#criticalCount span').textContent=crit.length;
  document.querySelector('#lowCount span').textContent=low.length;
  document.getElementById('criticalCount').title=crit.length?'🔴 Critical: '+crit.map(i=>i.name).join(', '):'No critical items';
  document.getElementById('lowCount').title=low.length?'🟡 Low: '+low.map(i=>i.name).join(', '):'No low stock';
  document.getElementById('sb-critical').querySelector('span').textContent=crit.length;
  document.getElementById('sb-low').querySelector('span').textContent=low.length;
  document.getElementById('sb-total').querySelector('span').textContent=items.length;
  const sales=await api('/api/sales?date='+today());
  const rev=Array.isArray(sales)?sales.reduce((s,x)=>s+x.total,0):0;
  document.querySelector('#todaySales span').textContent=rev.toFixed(2);
  checkStockAlerts();
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function showToast(msg,type) {
  const t=document.getElementById('toast');
  t.textContent=msg;
  t.style.background=type==='warning'?'linear-gradient(135deg,#f0932b,#e55039)':'linear-gradient(135deg,var(--primary),var(--primary-dark))';
  t.classList.add('show'); setTimeout(()=>t.classList.remove('show'),3000);
}

// ── Local AI Agent ────────────────────────────────────────────────────────────
async function askLocalAI(preset) {
  const input = document.getElementById('aiInput');
  const question = (preset || input.value.trim());
  if (!question) return;
  const q = question.toLowerCase();
  const messages = document.getElementById('aiMessages');

  messages.innerHTML += '<div class="ai-msg user"><div class="ai-bubble">' + question + '</div><div class="ai-avatar user-av"><i class="fas fa-user"></i></div></div>';
  const thinkId = 'think_' + Date.now();
  messages.innerHTML += '<div class="ai-msg bot" id="' + thinkId + '"><div class="ai-avatar"><i class="fas fa-robot"></i></div><div class="ai-bubble thinking"><span></span><span></span><span></span></div></div>';
  messages.scrollTop = messages.scrollHeight;
  input.value = '';
  chatHistory.push({ role: 'user', text: question });

  let allSales = [], allPurchases = [], items = [];
  try {
    const [s, p] = await Promise.all([
      fetch('/api/sales').then(r => r.json()).catch(() => []),
      fetch('/api/purchases').then(r => r.json()).catch(() => [])
    ]);
    allSales     = Array.isArray(s) ? s : [];
    allPurchases = Array.isArray(p) ? p : [];
    items        = itemsCache.map(analyze);
  } catch(e) {
    items = itemsCache.map(analyze);
  }

  let reply;
  try {
    reply = localAIEngine(q, items, allSales, allPurchases);
  } catch(e) {
    reply = '⚠️ Something went wrong analyzing your data. Try asking again!';
  }

  chatHistory.push({ role: 'ai', text: reply });
  const think = document.getElementById(thinkId);
  if (think) think.outerHTML = '<div class="ai-msg bot"><div class="ai-avatar"><i class="fas fa-robot"></i></div><div class="ai-bubble">' + reply + '</div></div>';
  messages.scrollTop = messages.scrollHeight;
}

function localAIEngine(q, items, allSales, allPurchases) {
  const critical=items.filter(i=>i.status==='critical');
  const low=items.filter(i=>i.status==='low');
  const ok=items.filter(i=>i.status==='ok');

  // ── date range detection ──
  const range=parseQueryDate(q);
  const filteredSales=filterByDate(allSales, range);
  const filteredPurchases=filterByDate(allPurchases, range);
  const rev=filteredSales.reduce((s,x)=>s+x.total,0);
  const spent=filteredPurchases.reduce((s,x)=>s+x.total,0);

  // label for the date range
  let dateLabel='today';
  if (range.single===yesterday()) dateLabel='yesterday';
  else if (range.single&&range.single!==today()) dateLabel=range.single;
  else if (range.from) dateLabel='from '+range.from+' to '+range.to;

  // ── sales query ──
  if (q.includes('sale')||q.includes('revenue')||q.includes('earn')||q.includes('sold')) {
    if (!filteredSales.length) return '📊 No sales recorded for <strong>'+dateLabel+'</strong>.';
    const totals={};
    filteredSales.forEach(s=>{totals[s.item_name]=(totals[s.item_name]||0)+s.total;});
    const top=Object.entries(totals).sort((a,b)=>b[1]-a[1])[0];
    const rows=filteredSales.map(s=>'<li>'+s.item_name+' — '+s.qty+' × '+INR(s.unit_price)+' = <strong>'+INR(s.total)+'</strong></li>').join('');
    return '💰 <strong>Sales for '+dateLabel+'</strong><br><ul>'+rows+'</ul><br>🏆 Best: <strong>'+top[0]+'</strong><br>💵 Total: <strong>'+INR(rev)+'</strong>';
  }

  // ── purchase bill / history ──
  // detect purchase intent: "purchase bill", "bought", "spent", "purchase history", "store purchase"
  // but NOT "what should I buy" or "what to buy" (those go to reorder suggestions)
  const isPurchaseQuery = (
    q.includes('purchase bill') ||
    q.includes('purchase history') ||
    q.includes('what did i buy') ||
    q.includes('what did we buy') ||
    q.includes('store purchase') ||
    q.includes('bought') ||
    q.includes('spent') ||
    (q.includes('purchase') && !q.includes('should') && !q.includes('what to')) ||
    (q.includes('1 week') && q.includes('purchase')) ||
    (q.includes('week') && q.includes('purchase')) ||
    (q.includes('yesterday') && (q.includes('purchase') || q.includes('bought') || q.includes('buy'))) ||
    (q.includes('today') && (q.includes('purchase') || q.includes('bought')))
  );

  if (isPurchaseQuery) {
    if (!filteredPurchases.length) {
      return '📦 No purchases recorded for <strong>' + dateLabel + '</strong>.<br><br>💡 Use the <strong>Buy for Store</strong> page to log purchases.';
    }
    // group by item name
    const byItem = {};
    filteredPurchases.forEach(function(p) {
      if (!byItem[p.item_name]) byItem[p.item_name] = { qty: 0, total: 0, cost: p.cost_per_unit };
      byItem[p.item_name].qty   += p.qty;
      byItem[p.item_name].total += p.total;
    });
    const rows = Object.entries(byItem).map(function([name, d]) {
      return '<li>' + productEmoji(name, '') + ' <strong>' + name + '</strong> — ' + d.qty + ' units @ ' + INR(d.cost) + ' = <strong>' + INR(d.total) + '</strong></li>';
    }).join('');
    const topSpend = Object.entries(byItem).sort((a, b) => b[1].total - a[1].total)[0];
    return '🛒 <strong>Purchase Bill for ' + dateLabel + '</strong><br><ul>' + rows + '</ul>' +
      '<br>🏆 Most spent on: <strong>' + topSpend[0] + '</strong>' +
      '<br>💸 Total Spent: <strong>' + INR(spent) + '</strong>' +
      '<br>📦 ' + filteredPurchases.length + ' transaction(s)';
  }

  // ── what to buy suggestion ──
  if (q.includes('buy') || q.includes('reorder') || q.includes('should i order') || q.includes('what to buy') || q.includes('what should')) {
    const needBuy = items.filter(i => i.reorderQty > 0).sort((a, b) => b.urgency - a.urgency);
    if (!needBuy.length) return '✅ Nothing to buy! All items stocked for 14+ days.';
    let r = '🛒 <strong>Recommended Purchases</strong><br><ul>';
    needBuy.forEach(i => { r += '<li>' + (i.status === 'critical' ? '🔴' : '🟡') + ' <strong>' + i.name + '</strong> — ' + i.reorderQty + ' units' + (i.unitPrice ? ' (' + INR(i.reorderCost) + ')' : '') + '</li>'; });
    return r + '</ul><br>💡 Go to <strong>Buy for Store</strong> page.';
  }

  // ── health / report ──
  if (q.includes('health')||q.includes('report')||q.includes('overview')||q.includes('status')) {
    const todaySales=filterByDate(allSales,{single:today()});
    const todayRev=todaySales.reduce((s,x)=>s+x.total,0);
    let r='📋 <strong>Inventory Health Report</strong><br><br>';
    r+='📦 Total: <strong>'+items.length+'</strong> items<br>';
    r+='🔴 Critical: <strong>'+critical.length+'</strong>'+(critical.length?' — '+critical.map(i=>i.name).join(', '):'')+'<br>';
    r+='🟡 Low: <strong>'+low.length+'</strong>'+(low.length?' — '+low.map(i=>i.name).join(', '):'')+'<br>';
    r+='🟢 OK: <strong>'+ok.length+'</strong><br>';
    r+='💰 Today revenue: <strong>'+INR(todayRev)+'</strong> ('+todaySales.length+' sales)<br><br>';
    r+=critical.length?'⚡ <strong>Urgent:</strong> '+critical.map(i=>i.name+' ('+i.daysLeft+'d)').join(', '):'✅ No critical items!';
    return r;
  }

  // ── at risk ──
  if (q.includes('risk')||q.includes('run out')||q.includes('critical')||q.includes('low stock')) {
    if (!critical.length&&!low.length) return '✅ All items well stocked. Nothing at risk!';
    let r='⚠️ <strong>Items Needing Attention</strong><br><br>';
    if (critical.length) { r+='🔴 <strong>CRITICAL:</strong><ul>'; critical.forEach(i=>{r+='<li><strong>'+i.name+'</strong> — '+i.daysLeft+'d left, need <strong>'+i.reorderQty+' units</strong></li>';}); r+='</ul>'; }
    if (low.length)      { r+='🟡 <strong>LOW:</strong><ul>';      low.forEach(i=>{r+='<li>'+i.name+' — ~'+i.daysLeft+'d left, suggest '+i.reorderQty+' units</li>';}); r+='</ul>'; }
    return r;
  }

  // ── weekly revenue ──
  if (q.includes('week')||q.includes('7 day')||q.includes('last week')) {
    const weekSales=filterByDate(allSales,{from:daysAgo(7),to:today()});
    if (!weekSales.length) return '📊 No sales in the last 7 days.';
    const byDay={};
    weekSales.forEach(s=>{byDay[s.date]=(byDay[s.date]||0)+s.total;});
    const weekRev=weekSales.reduce((s,x)=>s+x.total,0);
    let r='📈 <strong>Last 7 Days Revenue</strong><br><ul>';
    Object.entries(byDay).sort().forEach(([d,v])=>{r+='<li>'+d+': <strong>'+INR(v)+'</strong></li>';});
    return r+'</ul><br>💵 Total: <strong>'+INR(weekRev)+'</strong>';
  }

  // ── overstocked ──
  if (q.includes('overstock')||q.includes('too much')||q.includes('excess')) {
    const over=items.filter(i=>i.daysLeft>30&&i.daysLeft!==999);
    if (!over.length) return '📦 No overstocked items. Inventory looks balanced!';
    let r='📦 <strong>Overstocked (30+ days):</strong><ul>';
    over.forEach(i=>{r+='<li>'+i.name+' — ~'+i.daysLeft+'d of stock ('+i.currentStock+' units)</li>';});
    return r+'</ul>';
  }

  // ── top / best item ──
  if (q.includes('top')||q.includes('best')||q.includes('profit')||q.includes('most sold')) {
    if (!allSales.length) return '📊 No sales data yet.';
    const totals={};
    allSales.forEach(s=>{totals[s.item_name]=(totals[s.item_name]||0)+s.total;});
    const sorted=Object.entries(totals).sort((a,b)=>b[1]-a[1]);
    let r='🏆 <strong>Top Items by Revenue</strong><br><ul>';
    sorted.slice(0,5).forEach(([name,rev],idx)=>{r+='<li>'+(idx+1)+'. <strong>'+name+'</strong> — '+INR(rev)+'</li>';});
    return r+'</ul>';
  }

  // ── specific item ──
  const matchedItem=items.find(i=>q.includes(i.name.toLowerCase()));
  if (matchedItem) {
    const i=matchedItem;
    const iSales=allSales.filter(s=>s.item_name===i.name);
    return '🔍 <strong>'+i.name+'</strong><br><br>'+
      '📦 Stock: <strong>'+i.currentStock+' units</strong> · '+i.label+'<br>'+
      '⏱ Days left: <strong>'+(i.daysLeft===999?'∞':i.daysLeft+'d')+'</strong><br>'+
      '📈 Daily sales: <strong>'+i.dailySales+'/day</strong><br>'+
      '💰 Price: <strong>'+INR(i.unitPrice||0)+'</strong><br>'+
      '🛒 Reorder: <strong>'+i.reorderQty+' units</strong><br>'+
      '📋 All-time sold: <strong>'+iSales.reduce((s,x)=>s+x.qty,0)+' units</strong> = '+INR(iSales.reduce((s,x)=>s+x.total,0));
  }

  // ── context follow-up ──
  if (chatHistory.length>=3) {
    const prev=chatHistory[chatHistory.length-3];
    if (prev&&prev.text.toLowerCase().includes('critical')&&(q.includes('how many')||q.includes('which')))
      return '📌 Critical items right now: '+(critical.length?critical.map(i=>i.name+' ('+i.reorderQty+' units needed)').join(', '):'None! All resolved ✅');
  }

  // ── default ──
  const todayRev2=filterByDate(allSales,{single:today()}).reduce((s,x)=>s+x.total,0);
  let r='🤖 <strong>Store Snapshot</strong><br><br>';
  r+='📦 <strong>'+items.length+'</strong> items';
  if (critical.length) r+='<br>🔴 <strong>'+critical.length+' critical</strong>: '+critical.map(i=>i.name).join(', ');
  if (low.length)      r+='<br>🟡 <strong>'+low.length+' low</strong>: '+low.map(i=>i.name).join(', ');
  r+='<br>💰 Today: <strong>'+INR(todayRev2)+'</strong><br><br>';
  r+='💡 Try: <em>"yesterday sales"</em>, <em>"last 7 days revenue"</em>, <em>"health report"</em>, <em>"what to buy"</em>, or ask about a specific item like <em>"tell me about Milk"</em>';
  return r;
}

// ── Init ──────────────────────────────────────────────────────────────────────
(async () => {
  try { await requestNotifPermission(); } catch(e) {}
  try { await loadItems(); } catch(e) { itemsCache = []; }
  initCustomSelects();
  renderDashboard();
  renderItemsList();
  try { await updateHeaderStats(); } catch(e) {}
  setTodayDate('historyDate');
  setTodayDate('billDate');
})();
