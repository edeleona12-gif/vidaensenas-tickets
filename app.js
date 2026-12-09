/* ---------- estado local (solo UI, los datos reales viven en el servidor) ---------- */
var CURRENT_USER = null;
var SCREEN = { caja: 'panel', entrega: 'panel', admin: 'resumen' };
var loginRole = 'admin';
var loginUserId = null;
var loginEmail = '';
var loginError = '';
var entregaSearch = null;
var pendingAnular = null;
var menuDraft = null;
var usersDraft = null;
var ventaDraft = null; // { items: [{name,price,qty}], note: '' } — pedido en construcción en Caja
var ROLE_LABELS = { admin: 'Admin', caja: 'Caja', entrega: 'Entrega' };

/* ---------- utilidades ---------- */
function esc(s){
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c];
  });
}
function fmtMoney(n){ if (isNaN(n)) n = 0; return 'Q ' + Number(n).toFixed(2); }
function fmtDateTime(iso){
  if (!iso) return '—';
  var d = new Date(iso);
  return d.toLocaleDateString('es-GT') + ' ' + d.toLocaleTimeString('es-GT', {hour:'2-digit', minute:'2-digit'});
}
function flash(msg){
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(function(){ t.hidden = true; }, 4200);
}
async function api(method, url, body){
  var opts = { method: method, headers: {} };
  if (body !== undefined){ opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  var res = await fetch(url, opts);
  var data = null;
  try { data = await res.json(); } catch (e) { /* respuesta sin cuerpo JSON (ej. CSV) */ }
  if (!res.ok){
    var err = new Error((data && data.error) || ('http_' + res.status));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
function setApp(html){ document.getElementById('app').innerHTML = html; }

/* ---------- iconos ---------- */
function iconCheck(cls){
  return '<svg class="' + (cls||'rp-icon') + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.6"/>' +
    '<path d="M7.5 12.5l2.8 2.8L16.5 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';
}
function iconCross(cls){
  return '<svg class="' + (cls||'rp-icon') + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.6"/>' +
    '<path d="M9 9l6 6M15 9l-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '</svg>';
}
function iconPlus(){
  return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
}
function iconScan(){
  return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 8V5a1 1 0 011-1h3M20 8V5a1 1 0 00-1-1h-3M4 16v3a1 1 0 001 1h3M20 16v3a1 1 0 01-1 1h-3M4 12h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function iconHistory(){
  return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 12a9 9 0 109-9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3 5v5h5M12 7v5l3.5 3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function iconBack(){
  return '<svg viewBox="0 0 24 24" fill="none" style="width:16px;height:16px;" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function vsBadge(size){ return '<div class="vs-badge' + (size === 'lg' ? ' lg' : '') + '">VS</div>'; }
function statusBadge(status){
  var label = status === 'valido' ? 'Vigente' : (status === 'entregado' ? 'Entregado' : 'Anulado');
  return '<span class="badge badge-' + status + '">' + label + '</span>';
}
function statCard(label, value){
  return '<div class="stat-card"><div class="stat-label">' + esc(label) + '</div><div class="stat-value">' + value + '</div></div>';
}
function actionCard(icon, title, desc, onclick){
  return '<button class="action-card" onclick="' + onclick + '">' +
    '<div class="ac-title">' + icon + esc(title) + '</div>' +
    '<div class="ac-desc">' + esc(desc) + '</div>' +
  '</button>';
}
function backLink(label, onclick){
  return '<button class="btn btn-ghost btn-sm back-link" onclick="' + onclick + '">' + iconBack() + esc(label) + '</button>';
}
function topbarHTML(business){
  return '' +
  '<div class="topbar">' +
    '<div class="brand">' + vsBadge() + '<span class="brand-name">' + esc(business) + '</span></div>' +
    '<div class="who">' +
      '<span class="chip">' + esc(ROLE_LABELS[CURRENT_USER.role] || CURRENT_USER.role) + ' · ' + esc(CURRENT_USER.name) + '</span>' +
      '<button class="btn btn-ghost btn-sm" onclick="cerrarSesion()">Cerrar sesión</button>' +
    '</div>' +
  '</div>';
}

/* ---------- QR ---------- */
function qrSVG(text, sizePx){
  var qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  var count = qr.getModuleCount();
  var cell = sizePx / count;
  var rects = [];
  for (var r = 0; r < count; r++){
    for (var c = 0; c < count; c++){
      if (qr.isDark(r, c)) rects.push('<rect x="' + (c*cell).toFixed(2) + '" y="' + (r*cell).toFixed(2) + '" width="' + cell.toFixed(2) + '" height="' + cell.toFixed(2) + '"/>');
    }
  }
  return '<svg class="qr-svg" viewBox="0 0 ' + sizePx + ' ' + sizePx + '" width="' + sizePx + '" height="' + sizePx + '" role="img" aria-label="Código QR del ticket">' +
    '<rect width="' + sizePx + '" height="' + sizePx + '" fill="#ffffff"/><g fill="#14140f">' + rects.join('') + '</g></svg>';
}
function ticketItemsHTML(items){
  return (items || []).map(function(it){
    return '<div class="stub-item">' + esc(it.name) + (it.qty > 1 ? ' × ' + it.qty : '') + '</div>';
  }).join('');
}
function ticketStubHTML(business, t, footButton){
  var url = location.origin + location.pathname + '?t=' + t.code;
  return '' +
  '<div class="stub">' +
    '<div class="stub-head">' +
      '<div class="stub-biz">' + esc(business) + '</div>' +
      '<div class="stub-number tabular">Ticket #' + String(t.number).padStart(4,'0') + '</div>' +
    '</div>' +
    '<div class="stub-divider"></div>' +
    '<div class="stub-body">' +
      ticketItemsHTML(t.items) +
      (t.note ? '<div class="stub-note">' + esc(t.note) + '</div>' : '') +
      '<div class="stub-total tabular">' + fmtMoney(t.total) + '</div>' +
      '<div class="qr-frame">' + qrSVG(url, 200) + '</div>' +
      '<div class="stub-code">' + t.code + '</div>' +
      (footButton ? '' : '<div style="margin-top:14px;">' + statusBadge(t.status) + '</div>') +
      '<div class="stub-hint">' + (footButton ? 'Mostrá este código en el mostrador de entrega. Es válido una sola vez.' : 'Este es tu comprobante digital. Mostralo al momento de recoger tu pedido — es válido una sola vez.') + '</div>' +
    '</div>' +
    (footButton ? '<div class="stub-foot">' + footButton + '</div>' : '') +
  '</div>';
}

/* ---------- arranque / enrutado ---------- */
async function boot(){
  var params = new URLSearchParams(location.search);
  var code = params.get('t');
  if (code){ await renderPublicTicket(code.toUpperCase()); return; }
  try {
    var data = await api('GET', '/api/me');
    CURRENT_USER = data.user;
    await renderApp();
  } catch (e){
    CURRENT_USER = null;
    await renderLogin();
  }
}
function goHome(){ location.href = location.pathname; }
async function renderApp(){
  if (!CURRENT_USER){ await renderLogin(); return; }
  if (CURRENT_USER.role === 'caja') return renderCaja();
  if (CURRENT_USER.role === 'entrega') return renderEntrega();
  if (CURRENT_USER.role === 'admin') return renderAdmin();
  await renderLogin();
}
function handleAuthError(err){
  if (err && err.status === 401){ CURRENT_USER = null; renderLogin(); return true; }
  if (err && err.status === 403){ flash('No tenés permiso para hacer esto.'); return true; }
  return false;
}

/* ---------- LOGIN ---------- */
async function renderLogin(){
  setApp('<div class="login-wrap"><div class="card" style="max-width:360px;text-align:center;">Cargando…</div></div>');
  var users;
  try { users = await api('GET', '/api/users'); } catch (e){ users = []; }
  var business = 'Vida en Señas Villa Nueva';
  try { business = (await api('GET', '/api/business')).business; } catch (e){}

  var roleUsers = users.filter(function(u){ return u.role === loginRole; });
  if (!loginUserId || !roleUsers.some(function(u){ return u.id === loginUserId; })){
    loginUserId = roleUsers.length ? roleUsers[0].id : null;
  }
  var userOptions = roleUsers.map(function(u){
    return '<option value="' + u.id + '"' + (u.id === loginUserId ? ' selected' : '') + '>' + esc(u.name) + '</option>';
  }).join('');
  var roleBtns = ['admin','caja','entrega'].map(function(r){
    return '<button type="button" class="' + (loginRole === r ? 'active' : '') + '" onclick="setLoginRole(\'' + r + '\')">' + ROLE_LABELS[r] + '</button>';
  }).join('');
  var err = loginError ? '<div class="pin-error">' + esc(loginError) + '</div>' : '<div class="pin-error"></div>';

  setApp('' +
  '<div class="login-wrap">' +
    '<div class="login-shell">' +
      '<div class="login-hero">' +
        '<img class="login-logo" src="/logo.png" alt="Vida en Señas Villa Nueva">' +
        '<div class="eyebrow">Bienvenido a</div>' +
        '<h1>Vida en <span class="accent-word">Señas</span></h1>' +
        '<div class="place">VILLA NUEVA</div>' +
      '</div>' +
      '<div class="login-form">' +
        '<h2>Iniciar sesión</h2>' +
        '<div class="login-underline"></div>' +
        '<p class="sub">Ingresá tus credenciales para acceder al sistema de tickets.</p>' +
        (loginRole === 'admin' ?
          ('<div class="field"><label for="loginUsuario">Usuario</label>' +
            '<select id="loginUsuario" onchange="loginUserId=this.value">' + userOptions + '</select></div>')
        :
          ('<div class="field"><label for="loginEmail">Correo</label>' +
            '<input type="email" id="loginEmail" placeholder="correo@ejemplo.com" value="' + esc(loginEmail) + '" oninput="loginEmail=this.value" onkeydown="if(event.key===\'Enter\')document.getElementById(\'loginPin\').focus()"></div>')
        ) +
        '<div class="field"><label for="loginPin">Contraseña</label>' +
          '<input type="password" inputmode="numeric" id="loginPin" maxlength="6" placeholder="••••" onkeydown="if(event.key===\'Enter\')submitLogin()"></div>' +
        '<div class="field"><label>Tipo de acceso</label><div class="role-toggle">' + roleBtns + '</div></div>' +
        err +
        '<button class="btn btn-primary btn-block" style="margin-top:6px;" id="btnLogin" onclick="submitLogin()">Ingresar</button>' +
        '<div class="login-foot">Acceso seguro · ' + esc(business) + '</div>' +
      '</div>' +
    '</div>' +
  '</div>');
}
function setLoginRole(role){ loginRole = role; loginUserId = null; loginEmail = ''; loginError = ''; renderLogin(); }
async function submitLogin(){
  var pin = (document.getElementById('loginPin') || {}).value || '';
  var payload;
  if (loginRole === 'admin'){
    var select = document.getElementById('loginUsuario');
    payload = { userId: select ? select.value : loginUserId, pin: pin.trim() };
  } else {
    var emailInput = document.getElementById('loginEmail');
    payload = { email: emailInput ? emailInput.value.trim() : loginEmail, pin: pin.trim() };
  }
  document.getElementById('btnLogin').disabled = true;
  try {
    var data = await api('POST', '/api/login', payload);
    CURRENT_USER = data.user;
    loginError = '';
    SCREEN = { caja: 'panel', entrega: 'panel', admin: 'resumen' };
    await renderApp();
  } catch (e){
    loginError = 'Usuario o contraseña incorrectos.';
    await renderLogin();
  }
}
async function cerrarSesion(){
  try { await api('POST', '/api/logout'); } catch (e){}
  CURRENT_USER = null;
  entregaSearch = null; menuDraft = null; usersDraft = null;
  await renderLogin();
}

/* ---------- CAJA ---------- */
async function renderCaja(){
  var business, summary;
  try {
    business = (await api('GET', '/api/business')).business;
  } catch (e){ if (handleAuthError(e)) return; business = 'Vida en Señas Villa Nueva'; }

  var screen = SCREEN.caja;
  if (screen === 'venta') return renderCajaVenta(business);
  if (screen === 'historial') return renderCajaHistorial(business);

  try { summary = await api('GET', '/api/summary'); } catch (e){ if (handleAuthError(e)) return; summary = {}; }
  setApp(topbarHTML(business) + '<div class="screen">' +
    '<h1>Panel principal</h1><p class="muted" style="margin:4px 0 20px;">Hola, ' + esc(CURRENT_USER.name) + '.</p>' +
    '<div class="stack">' +
      '<div class="stat-grid">' +
        statCard('Tickets hoy', summary.ticketsHoy || 0) +
        statCard('Pendientes', summary.pendientes || 0) +
        statCard('Venta del día', fmtMoney(summary.ventaHoy || 0)) +
      '</div>' +
      '<div class="action-grid">' +
        actionCard(iconPlus(), '+ Nueva venta', 'Crear pedido y ticket QR', "setCajaScreen('venta')") +
        actionCard(iconHistory(), 'Historial', 'Consultar pedidos y estados', "setCajaScreen('historial')") +
      '</div>' +
    '</div></div>');
}
function setCajaScreen(s){ SCREEN.caja = s; if (s === 'venta') resetVentaDraft(); renderCaja(); }
function resetVentaDraft(){ ventaDraft = { items: [], note: '' }; }
async function renderCajaVenta(business){
  var menu = [];
  try { menu = await api('GET', '/api/menu'); } catch (e){ if (handleAuthError(e)) return; }
  if (!ventaDraft) resetVentaDraft();
  var menuButtons = menu.map(function(m, i){
    return '<button class="menu-item-btn" data-menu-idx="' + i + '" onclick="fillItemFromMenu(this)">' +
      '<span class="mi-name">' + esc(m.name) + '</span><span class="mi-price">' + fmtMoney(m.price) + '</span></button>';
  }).join('');
  window.__menuCache = menu;

  var itemRows = ventaDraft.items.map(function(it, i){
    return '<div class="venta-item-row">' +
      '<div class="vi-name">' + esc(it.name) + (it.qty > 1 ? ' × ' + it.qty : '') + '</div>' +
      '<div class="vi-total tabular">' + fmtMoney(it.price * it.qty) + '</div>' +
      '<button class="btn btn-ghost btn-sm" onclick="quitarVentaItem(' + i + ')">Quitar</button>' +
    '</div>';
  }).join('');
  var itemsBlock = ventaDraft.items.length
    ? '<div class="venta-items-list">' + itemRows + '</div>'
    : '<p class="muted" style="margin:10px 0;">Todavía no agregaste ninguna comida al pedido.</p>';
  var granTotal = ventaDraft.items.reduce(function(s, it){ return s + it.price * it.qty; }, 0);

  setApp(topbarHTML(business) + '<div class="screen">' + backLink('Volver al panel', "setCajaScreen('panel')") +
  '<div class="card">' +
    '<p class="eyebrow">Pedido</p><h2 style="margin-bottom:14px;">Elegí del menú o escribí el pedido</h2>' +
    '<p class="muted" style="margin:-8px 0 16px;">Hacé clic en el menú para agregar comidas al pedido, o escribí un producto manual abajo. Podés agregar varias comidas antes de generar el ticket.</p>' +
    '<div class="menu-grid" style="margin-bottom:20px;">' + menuButtons + '</div>' +
    '<div class="row" style="align-items:flex-start;">' +
      '<div class="field" style="flex:2;min-width:200px;"><label for="itemName">Producto</label>' +
        '<input type="text" id="itemName" placeholder="Ej. Plato de comida" oninput="updateTotal()"></div>' +
      '<div class="field" style="flex:1;min-width:110px;"><label for="itemPrice">Precio (Q)</label>' +
        '<input type="number" id="itemPrice" min="0" step="0.01" placeholder="0.00" oninput="updateTotal()"></div>' +
      '<div class="field" style="flex:1;min-width:90px;"><label for="itemQty">Cantidad</label>' +
        '<input type="number" id="itemQty" min="1" step="1" value="1" oninput="updateTotal()"></div>' +
    '</div>' +
    '<div class="space-between" style="margin-top:6px;margin-bottom:22px;">' +
      '<div><span class="muted">Subtotal: </span><span class="tabular" id="totalPreview" style="font-size:1.1rem;font-weight:700;">Q 0.00</span></div>' +
      '<button class="btn" onclick="agregarVentaItem()">+ Agregar comida al pedido</button>' +
    '</div>' +
    '<p class="eyebrow">Comidas del pedido</p>' +
    itemsBlock +
    '<div class="field" style="margin-top:16px;"><label for="ventaNote">Comentario del pedido (opcional)</label>' +
      '<input type="text" id="ventaNote" value="' + esc(ventaDraft.note) + '" oninput="ventaDraft.note=this.value" placeholder="Ej. mesa 5, para llevar"></div>' +
    '<div class="space-between" style="margin-top:6px;">' +
      '<div><span class="muted">Total del pedido: </span><span class="tabular" id="granTotalPreview" style="font-size:1.3rem;font-weight:700;">' + fmtMoney(granTotal) + '</span></div>' +
      '<button class="btn btn-primary" id="btnCrearTicket" onclick="crearTicket()">Generar ticket</button>' +
    '</div>' +
  '</div></div>');
}
function agregarItemAlPedido(name, price, qty){
  if (!ventaDraft) resetVentaDraft();
  var existing = ventaDraft.items.find(function(it){ return it.name === name && it.price === price; });
  if (existing) existing.qty += qty;
  else ventaDraft.items.push({ name: name, price: price, qty: qty });
}
function fillItemFromMenu(btn){
  var idx = parseInt(btn.getAttribute('data-menu-idx'), 10);
  var m = (window.__menuCache || [])[idx];
  if (!m) return;
  agregarItemAlPedido(m.name, m.price, 1);
  renderCaja();
}
function updateTotal(){
  var price = parseFloat(document.getElementById('itemPrice').value) || 0;
  var qty = parseInt(document.getElementById('itemQty').value, 10) || 0;
  document.getElementById('totalPreview').textContent = fmtMoney(price * qty);
}
function agregarVentaItem(){
  var name = document.getElementById('itemName').value.trim();
  var priceRaw = document.getElementById('itemPrice').value;
  var price = parseFloat(priceRaw);
  var qty = Math.max(1, parseInt(document.getElementById('itemQty').value, 10) || 1);
  if (!name){ flash('Escribí o elegí un producto.'); return; }
  if (priceRaw === '' || isNaN(price) || price < 0){ flash('Ingresá un precio válido.'); return; }
  agregarItemAlPedido(name, price, qty);
  renderCaja();
}
function quitarVentaItem(idx){
  if (!ventaDraft) return;
  ventaDraft.items.splice(idx, 1);
  renderCaja();
}
async function crearTicket(){
  if (!ventaDraft || !ventaDraft.items.length){ flash('Agregá al menos una comida al pedido.'); return; }
  var noteEl = document.getElementById('ventaNote');
  var note = (noteEl ? noteEl.value : ventaDraft.note || '').trim();
  document.getElementById('btnCrearTicket').disabled = true;
  try {
    var ticket = await api('POST', '/api/tickets', { items: ventaDraft.items, note: note });
    var business = (await api('GET', '/api/business')).business;
    resetVentaDraft();
    setApp(topbarHTML(business) + '<div class="screen screen-narrow">' +
      ticketStubHTML(business, ticket, '<button class="btn btn-primary btn-block" onclick="dismissCreated()">Generar otro ticket</button>') +
    '</div>');
  } catch (e){
    if (!handleAuthError(e)) flash('No se pudo generar el ticket. Intentá de nuevo.');
    var btn = document.getElementById('btnCrearTicket');
    if (btn) btn.disabled = false;
  }
}
function dismissCreated(){ SCREEN.caja = 'venta'; resetVentaDraft(); renderCaja(); }
async function renderCajaHistorial(business){
  var mine = [];
  try { mine = await api('GET', '/api/tickets/mine'); } catch (e){ if (handleAuthError(e)) return; }
  var rows = mine.map(function(t){
    var prod = (t.items || []).map(function(it){ return esc(it.name) + (it.qty>1?' ×'+it.qty:''); }).join(', ');
    return '<tr><td class="tabular">#' + t.number + '</td><td>' + prod + '</td>' +
      '<td class="tabular">' + fmtMoney(t.total) + '</td><td>' + fmtDateTime(t.createdAt) + '</td><td>' + statusBadge(t.status) + '</td></tr>';
  }).join('');
  if (!rows) rows = '<tr><td colspan="5" class="muted">Todavía no generaste tickets.</td></tr>';
  setApp(topbarHTML(business) + '<div class="screen">' + backLink('Volver al panel', "setCajaScreen('panel')") +
    '<div class="card"><p class="eyebrow">Tus tickets</p><div class="table-wrap"><table><thead><tr><th>#</th><th>Producto</th><th>Total</th><th>Fecha</th><th>Estado</th></tr></thead><tbody>' + rows + '</tbody></table></div></div></div>');
}

/* ---------- ENTREGA ---------- */
async function renderEntrega(){
  var business;
  try { business = (await api('GET', '/api/business')).business; } catch (e){ if (handleAuthError(e)) return; business = 'Vida en Señas Villa Nueva'; }
  var screen = SCREEN.entrega;
  if (screen === 'validar') return renderEntregaValidar(business);
  if (screen === 'historial') return renderEntregaHistorial(business);

  var summary = {};
  try { summary = await api('GET', '/api/summary'); } catch (e){ if (handleAuthError(e)) return; }
  setApp(topbarHTML(business) + '<div class="screen">' +
    '<h1>Panel principal</h1><p class="muted" style="margin:4px 0 20px;">Hola, ' + esc(CURRENT_USER.name) + '.</p>' +
    '<div class="stack">' +
      '<div class="stat-grid">' +
        statCard('Validados hoy (yo)', summary.validadosHoy || 0) +
        statCard('Pendientes de entrega', summary.pendientesGlobal || 0) +
        statCard('Entregados hoy', summary.entregadosHoyGlobal || 0) +
      '</div>' +
      '<div class="action-grid">' +
        actionCard(iconScan(), 'Validar ticket', 'Escanear o escribir código', "setEntregaScreen('validar')") +
        actionCard(iconHistory(), 'Historial', 'Consultar entregas realizadas', "setEntregaScreen('historial')") +
      '</div>' +
    '</div></div>');
}
function setEntregaScreen(s){ SCREEN.entrega = s; entregaSearch = null; renderEntrega(); }
function renderEntregaValidar(business){
  var panel = '';
  if (entregaSearch){
    if (entregaSearch.notFound){
      panel = '<div class="result-panel rp-notfound row" style="align-items:center;">' + iconCross() +
        '<span>No encontramos ningún ticket con el código <strong>' + esc(entregaSearch.code) + '</strong>. Verificalo e intentá de nuevo.</span></div>';
    } else if (entregaSearch.ticket.status === 'valido'){
      var t2 = entregaSearch.ticket;
      var itemsList2 = (t2.items || []).map(function(it){
        return '<div>' + esc(it.name) + (it.qty>1?' × '+it.qty:'') + '</div>';
      }).join('');
      panel = '<div class="result-panel rp-valido">' +
        '<div class="space-between" style="margin-bottom:14px;"><div>' +
        '<div class="muted tabular" style="font-size:.85rem;">Ticket #' + String(t2.number).padStart(4,'0') + '</div>' +
        '<div style="font-weight:700;font-size:1.05rem;">' + itemsList2 + '</div>' +
        (t2.note ? '<div class="muted">' + esc(t2.note) + '</div>' : '') + '</div>' + statusBadge(t2.status) + '</div>' +
        '<button class="btn btn-primary btn-block" id="btnConfirmar" onclick="confirmarEntrega()">Confirmar entrega</button></div>';
    } else if (entregaSearch.ticket.status === 'entregado'){
      var t3 = entregaSearch.ticket;
      var itemsList3 = (t3.items || []).map(function(it){ return esc(it.name) + (it.qty>1?' × '+it.qty:''); }).join(', ');
      panel = '<div class="result-panel rp-entregado row" style="align-items:flex-start;">' + iconCross() +
        '<div><strong>Este ticket ya fue entregado.</strong><br>Ticket #' + String(t3.number).padStart(4,'0') + ' — ' + itemsList3 + '</div></div>';
    } else {
      panel = '<div class="result-panel rp-anulado row" style="align-items:center;">' + iconCross() + '<span>Este ticket fue <strong>anulado</strong> y ya no tiene validez.</span></div>';
    }
  }
  setApp(topbarHTML(business) + '<div class="screen screen-narrow">' + backLink('Volver al panel', "setEntregaScreen('panel')") +
  '<div class="card"><p class="eyebrow">Entrega de pedido</p><h2 style="margin-bottom:16px;">Ingresá el código del ticket</h2>' +
    '<input class="code-input" id="codeInput" maxlength="6" placeholder="AB12CD" value="' + esc(entregaSearch ? entregaSearch.code : '') + '" onkeydown="if(event.key===\'Enter\')buscarTicket()">' +
    '<button class="btn btn-primary btn-block" style="margin-top:12px;" onclick="buscarTicket()">Buscar</button>' +
    panel +
  '</div></div>');
}
async function buscarTicket(){
  var code = document.getElementById('codeInput').value.trim().toUpperCase();
  if (!code){ flash('Ingresá un código.'); return; }
  try {
    var ticket = await api('GET', '/api/tickets/lookup/' + encodeURIComponent(code));
    entregaSearch = { code: code, ticket: ticket };
  } catch (e){
    if (handleAuthError(e)) return;
    entregaSearch = { code: code, notFound: true };
  }
  renderEntrega();
  var el = document.getElementById('codeInput');
  if (el) el.focus();
}
async function confirmarEntrega(){
  if (!entregaSearch || !entregaSearch.ticket) return;
  var code = entregaSearch.ticket.code;
  var btn = document.getElementById('btnConfirmar');
  if (btn) btn.disabled = true;
  try {
    var ticket = await api('POST', '/api/tickets/' + encodeURIComponent(code) + '/redeem');
    var business = (await api('GET', '/api/business')).business;
    var itemsList = (ticket.items || []).map(function(it){ return esc(it.name) + (it.qty>1?' × '+it.qty:''); }).join(', ');
    setApp(topbarHTML(business) + '<div class="screen screen-narrow"><div class="card" style="text-align:center;">' +
      iconCheck('rp-icon') + '<h2 style="margin:10px 0 4px;">Entregado</h2>' +
      '<p class="muted" style="margin-bottom:4px;">Ticket #' + String(ticket.number).padStart(4,'0') + ' — ' + itemsList + '</p>' +
      '<p class="muted" style="margin-bottom:18px;">Código ' + ticket.code + '</p>' +
      '<button class="btn btn-primary btn-block" onclick="setEntregaScreen(\'validar\')">Validar otro ticket</button>' +
    '</div></div>');
  } catch (e){
    if (handleAuthError(e)) return;
    if (e.status === 409){
      flash('Este ticket ya había sido entregado justo antes. Se actualizó la información.');
      entregaSearch = { code: code, ticket: (e.data && e.data.ticket) || entregaSearch.ticket };
      renderEntrega();
    } else {
      flash('No se pudo confirmar la entrega. Intentá de nuevo.');
      if (btn) btn.disabled = false;
    }
  }
}
async function renderEntregaHistorial(business){
  var mine = [];
  try { mine = await api('GET', '/api/tickets/mine'); } catch (e){ if (handleAuthError(e)) return; }
  var rows = mine.map(function(t){
    var prod = (t.items || []).map(function(it){ return esc(it.name) + (it.qty>1?' ×'+it.qty:''); }).join(', ');
    return '<tr><td class="tabular">#' + t.number + '</td><td>' + prod + (t.note ? ' <span class="muted">(' + esc(t.note) + ')</span>' : '') + '</td></tr>';
  }).join('');
  if (!rows) rows = '<tr><td colspan="2" class="muted">Todavía no validaste ningún ticket.</td></tr>';
  setApp(topbarHTML(business) + '<div class="screen">' + backLink('Volver al panel', "setEntregaScreen('panel')") +
    '<div class="card"><p class="eyebrow">Tus entregas</p><div class="table-wrap"><table><thead><tr><th>#</th><th>Producto</th></tr></thead><tbody>' + rows + '</tbody></table></div></div></div>');
}

/* ---------- ADMIN ---------- */
function setAdminTab(tab){ SCREEN.admin = tab; renderAdmin(); }
async function renderAdmin(){
  var business;
  try { business = (await api('GET', '/api/business')).business; } catch (e){ if (handleAuthError(e)) return; business = 'Vida en Señas Villa Nueva'; }
  var tab = SCREEN.admin;
  var tabs = ['resumen','tickets','menu','usuarios','ajustes'];
  var labels = { resumen:'Resumen', tickets:'Tickets', menu:'Menú', usuarios:'Usuarios', ajustes:'Ajustes' };
  var tabBtns = tabs.map(function(t){
    return '<button class="tab-btn' + (t===tab?' active':'') + '" onclick="setAdminTab(\'' + t + '\')">' + labels[t] + '</button>';
  }).join('');
  var shell = topbarHTML(business) + '<div class="screen"><h1>Panel principal</h1><p class="muted" style="margin:4px 0 20px;">Hola, ' + esc(CURRENT_USER.name) + '.</p><div class="tabs">' + tabBtns + '</div><div id="admin-content">Cargando…</div></div>';
  setApp(shell);

  var content = '';
  try {
    if (tab === 'resumen') content = await adminResumenHTML();
    else if (tab === 'tickets') content = await adminTicketsHTML();
    else if (tab === 'menu') content = await adminMenuHTML();
    else if (tab === 'usuarios') content = await adminUsuariosHTML();
    else content = adminAjustesHTML(business);
  } catch (e){
    if (handleAuthError(e)) return;
    content = '<p class="muted">No se pudo cargar esta sección.</p>';
  }
  var holder = document.getElementById('admin-content');
  if (holder) holder.innerHTML = content;
}
async function adminResumenHTML(){
  var s = await api('GET', '/api/summary');
  return '' +
  '<div class="stack">' +
    '<div class="stat-grid">' +
      statCard('Tickets generados hoy', s.ticketsHoy || 0) +
      statCard('Vendido hoy', fmtMoney(s.vendidoHoy || 0)) +
      statCard('Entregados hoy', s.entregadosHoy || 0) +
      statCard('Pendientes de entrega', s.pendientesHoy || 0) +
    '</div>' +
    '<div class="card"><p class="eyebrow">Histórico</p>' +
      '<div class="space-between"><span class="muted">Tickets generados en total</span><span class="tabular" style="font-weight:700;">' + (s.totalTickets || 0) + '</span></div>' +
      '<div class="space-between" style="margin-top:8px;"><span class="muted">Ventas totales (sin anulados)</span><span class="tabular" style="font-weight:700;">' + fmtMoney(s.totalHistorico || 0) + '</span></div>' +
    '</div>' +
  '</div>';
}
async function adminTicketsHTML(){
  var tickets = await api('GET', '/api/tickets');
  var rows = tickets.map(function(t){
    var prodNames = (t.items || []).map(function(it){ return it.name; }).join(' ');
    var search = (t.code + ' ' + prodNames + ' ' + t.createdByName).toLowerCase();
    var prodDisplay = (t.items || []).map(function(it){ return esc(it.name) + (it.qty>1?' ×'+it.qty:''); }).join(', ');
    var accion = t.status === 'valido'
      ? (pendingAnular === t.code
          ? '<span class="muted">¿Anular? </span><button class="btn btn-danger btn-sm" onclick="anularTicket(\'' + t.code + '\')">Sí</button> <button class="btn btn-ghost btn-sm" onclick="cancelAnular()">No</button>'
          : '<button class="btn btn-ghost btn-sm" onclick="askAnular(\'' + t.code + '\')">Anular</button>')
      : '';
    return '<tr data-search="' + esc(search) + '"><td class="tabular">#' + t.number + '</td><td class="tabular">' + t.code + '</td>' +
      '<td>' + prodDisplay + '</td><td class="tabular">' + fmtMoney(t.total) + '</td>' +
      '<td>' + esc(t.createdByName) + '</td><td>' + fmtDateTime(t.createdAt) + '</td><td>' + statusBadge(t.status) + '</td>' +
      '<td>' + (t.usedByName ? esc(t.usedByName) : '—') + '</td><td>' + accion + '</td></tr>';
  }).join('');
  if (!rows) rows = '<tr><td colspan="9" class="muted">Todavía no se generaron tickets.</td></tr>';
  return '' +
  '<div class="stack">' +
    '<div class="space-between">' +
      '<input type="text" id="ticketFilter" placeholder="Buscar por código, producto o cajero..." oninput="filterTickets()" style="max-width:340px;">' +
      '<a class="btn" href="/api/tickets/export.csv">Descargar historial (CSV)</a>' +
    '</div>' +
    '<div class="table-wrap"><table><thead><tr><th>#</th><th>Código</th><th>Producto</th><th>Total</th><th>Cajero</th><th>Generado</th><th>Estado</th><th>Entregó</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
  '</div>';
}
function filterTickets(){
  var q = document.getElementById('ticketFilter').value.trim().toLowerCase();
  document.querySelectorAll('tr[data-search]').forEach(function(tr){
    tr.classList.toggle('row-hidden', tr.getAttribute('data-search').indexOf(q) === -1);
  });
}
function askAnular(code){ pendingAnular = code; renderAdmin(); }
function cancelAnular(){ pendingAnular = null; renderAdmin(); }
async function anularTicket(code){
  pendingAnular = null;
  try { await api('POST', '/api/tickets/' + encodeURIComponent(code) + '/void'); }
  catch (e){ if (!handleAuthError(e)) flash('No se pudo anular el ticket.'); }
  renderAdmin();
}
async function adminMenuHTML(){
  if (!menuDraft) menuDraft = await api('GET', '/api/menu');
  var rows = menuDraft.map(function(m, i){
    return '<div class="menu-row" data-menu-row="' + i + '">' +
      '<div class="field" style="margin:0;"><label>Producto</label><input type="text" id="menu-name-' + i + '" value="' + esc(m.name) + '"></div>' +
      '<div class="field" style="margin:0;"><label>Precio (Q)</label><input type="number" min="0" step="0.01" id="menu-price-' + i + '" value="' + esc(m.price) + '"></div>' +
      '<button class="btn btn-ghost btn-sm" onclick="eliminarMenuItem(' + i + ')">Eliminar</button>' +
    '</div>';
  }).join('');
  return '<div class="card"><p class="eyebrow">Menú y precios</p>' +
    '<div class="stack" style="gap:0;">' + (rows || '<p class="muted">No hay productos.</p>') + '</div>' +
    '<div class="row" style="margin-top:16px;"><button class="btn" onclick="agregarMenuItem()">+ Agregar producto</button>' +
    '<button class="btn btn-primary" onclick="guardarMenu()">Guardar cambios</button></div></div>';
}
function syncMenuDraftFromDOM(){
  document.querySelectorAll('[data-menu-row]').forEach(function(row){
    var idx = row.getAttribute('data-menu-row');
    var nameEl = document.getElementById('menu-name-' + idx), priceEl = document.getElementById('menu-price-' + idx);
    if (nameEl && menuDraft[idx]){ menuDraft[idx].name = nameEl.value; menuDraft[idx].price = priceEl.value; }
  });
}
function agregarMenuItem(){ syncMenuDraftFromDOM(); menuDraft.push({ name: '', price: 0 }); renderAdmin(); }
function eliminarMenuItem(idx){ syncMenuDraftFromDOM(); menuDraft.splice(idx, 1); renderAdmin(); }
async function guardarMenu(){
  syncMenuDraftFromDOM();
  var clean = menuDraft.filter(function(m){ return String(m.name).trim() && !isNaN(parseFloat(m.price)); });
  if (!clean.length){ flash('Agregá al menos un producto con nombre y precio válidos.'); return; }
  try {
    menuDraft = await api('PUT', '/api/menu', clean);
    flash('Menú actualizado.');
  } catch (e){ if (!handleAuthError(e)) flash('No se pudo guardar el menú.'); }
  renderAdmin();
}
async function adminUsuariosHTML(){
  if (!usersDraft) usersDraft = (await api('GET', '/api/admin/users')).map(function(u){ return { id: u.id, name: u.name, role: u.role, email: u.email || '', pin: '' }; });
  var rows = usersDraft.map(function(u, i){
    return '<div class="user-row" data-user-row="' + i + '">' +
      '<div class="field" style="margin:0;"><label>Nombre</label><input type="text" id="user-name-' + i + '" value="' + esc(u.name) + '"></div>' +
      '<div class="field" style="margin:0;"><label>Correo' + (u.role === 'admin' ? ' (no se usa para iniciar sesión)' : '') + '</label><input type="email" id="user-email-' + i + '" value="' + esc(u.email) + '" placeholder="correo@ejemplo.com"></div>' +
      '<div class="field" style="margin:0;"><label>Nueva contraseña (opcional)</label><input type="text" inputmode="numeric" id="user-pin-' + i + '" value="" maxlength="6" placeholder="4 a 6 dígitos"></div>' +
      '<div class="field" style="margin:0;"><label>Rol</label><span class="chip" style="display:inline-flex;">' + esc(ROLE_LABELS[u.role] || u.role) + '</span></div>' +
      '<span></span>' +
    '</div>';
  }).join('');
  return '<div class="card"><p class="eyebrow">Usuarios</p>' +
    '<p class="helper-text" style="margin-bottom:14px;">Por seguridad no se muestran las contraseñas actuales. Dejá el campo vacío para conservar la actual, o escribí una nueva de 4 a 6 dígitos. Caja y Entrega inician sesión con su correo; Admin sigue usando el selector de usuario.</p>' +
    '<div class="stack" style="gap:0;">' + rows + '</div>' +
    '<div class="row" style="margin-top:16px;"><button class="btn btn-primary" onclick="guardarUsuarios()">Guardar cambios</button></div></div>';
}
function syncUsersDraftFromDOM(){
  document.querySelectorAll('[data-user-row]').forEach(function(row){
    var idx = row.getAttribute('data-user-row');
    var nameEl = document.getElementById('user-name-' + idx), emailEl = document.getElementById('user-email-' + idx), pinEl = document.getElementById('user-pin-' + idx);
    if (nameEl && usersDraft[idx]){ usersDraft[idx].name = nameEl.value; usersDraft[idx].email = emailEl.value; usersDraft[idx].pin = pinEl.value; }
  });
}
async function guardarUsuarios(){
  syncUsersDraftFromDOM();
  var payload = usersDraft.map(function(u){ return { id: u.id, name: u.name.trim(), email: u.email.trim(), pin: u.pin.trim() }; });
  if (payload.some(function(u){ return !u.name; })){ flash('Cada usuario necesita un nombre.'); return; }
  try {
    await api('PUT', '/api/admin/users', payload);
    usersDraft = null;
    flash('Usuarios actualizados.');
  } catch (e){
    if (handleAuthError(e)) return;
    if (e && e.status === 400 && e.data && e.data.error === 'duplicate_email'){
      flash('Ese correo ya lo usa otro usuario: ' + e.data.email);
    } else {
      flash('No se pudieron guardar los usuarios.');
    }
  }
  renderAdmin();
}
function adminAjustesHTML(business){
  return '' +
  '<div class="stack">' +
    '<div class="card"><p class="eyebrow">Organización</p>' +
      '<div class="field"><label for="biz-name-input">Nombre</label><input type="text" id="biz-name-input" value="' + esc(business) + '"></div>' +
      '<button class="btn btn-primary" onclick="guardarNegocio()">Guardar</button></div>' +
    '<div class="card"><p class="eyebrow">Sobre la seguridad</p>' +
      '<p class="muted">Las contraseñas se guardan cifradas en el servidor (bcrypt) y nunca se muestran de nuevo, ni siquiera al Admin. Cada rol solo puede hacer lo que le corresponde: Caja no puede validar tickets y Entrega no puede crearlos.</p></div>' +
  '</div>';
}
async function guardarNegocio(){
  var name = document.getElementById('biz-name-input').value.trim();
  if (!name){ flash('Escribí un nombre para la organización.'); return; }
  try { await api('PUT', '/api/settings/business', { business: name }); flash('Nombre actualizado.'); }
  catch (e){ if (!handleAuthError(e)) flash('No se pudo guardar.'); }
  renderAdmin();
}

/* ---------- vista pública del ticket (QR, sin login) ---------- */
async function renderPublicTicket(code){
  setApp('<div class="login-wrap"><div class="card" style="max-width:360px;text-align:center;">Cargando…</div></div>');
  try {
    var data = await api('GET', '/api/public/ticket/' + encodeURIComponent(code));
    setApp('<div class="login-wrap"><div class="stack" style="align-items:center;">' +
      ticketStubHTML(data.business, data.ticket, null) +
      '<button class="btn btn-ghost btn-sm" onclick="goHome()">Ir al sistema</button>' +
    '</div></div>');
  } catch (e){
    setApp('<div class="login-wrap"><div class="card login-card">' + iconCross() +
      '<h2 style="margin:10px 0;">Ticket no encontrado</h2><p class="muted">Este código no corresponde a ningún ticket.</p>' +
      '<button class="btn" style="margin-top:14px;" onclick="goHome()">Ir al sistema</button></div></div>');
  }
}

boot();
