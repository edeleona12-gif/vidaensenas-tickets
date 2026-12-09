require('dotenv').config();
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

app.use(express.json());
app.set('trust proxy', 1); // necesario detrás del proxy HTTPS de Render/Railway/etc.
app.use(session({
  secret: process.env.SESSION_SECRET || 'vida-en-senas-dev-secret-cambiar-en-produccion',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 12 },
}));

/* ---------- helpers ---------- */
function round2(n){ return Math.round((n + Number.EPSILON) * 100) / 100; }
async function genCode(){
  let code, exists;
  do {
    code = Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
    exists = (await db.query('SELECT 1 FROM tickets WHERE code = $1', [code])).rows.length > 0;
  } while (exists);
  return code;
}
function isToday(dateLike){
  if (!dateLike) return false;
  const d = new Date(dateLike), n = new Date();
  return d.toDateString() === n.toDateString();
}
function publicUser(u){ return { id: u.id, name: u.name, role: u.role }; }
function requireAuth(req, res, next){
  if (!req.session.user) return res.status(401).json({ error: 'no_session' });
  next();
}
function requireRole(...roles){
  return (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ error: 'no_session' });
    if (!roles.includes(req.session.user.role)) return res.status(403).json({ error: 'forbidden' });
    next();
  };
}
function asyncRoute(fn){
  return (req, res, next) => fn(req, res, next).catch(next);
}
function rowToTicket(r){
  return {
    code: r.code, number: r.number, items: r.items || [], note: r.note || '',
    total: r.total, createdBy: r.created_by, createdByName: r.created_by_name,
    createdAt: r.created_at, status: r.status, usedBy: r.used_by, usedByName: r.used_by_name, usedAt: r.used_at,
  };
}
// Vista reducida de un ticket para el rol Entrega: solo lo necesario para
// identificar y entregar el pedido (número, comidas y nota, y estado) — sin
// precio (ni por comida ni total), sin quién lo generó ni fechas.
function rowToTicketForEntrega(r){
  const items = (r.items || []).map(it => ({ name: it.name, qty: it.qty }));
  return {
    code: r.code, number: r.number, items, note: r.note || '', status: r.status,
  };
}

/* ---------- auth ---------- */
app.get('/api/users', asyncRoute(async (req, res) => {
  const r = await db.query('SELECT id, name, role FROM users ORDER BY role, name');
  res.json(r.rows);
}));
app.get('/api/business', asyncRoute(async (req, res) => {
  res.json({ business: await db.getSetting('business', 'Vida en Señas Villa Nueva') });
}));
app.post('/api/login', asyncRoute(async (req, res) => {
  const { userId, email, pin } = req.body || {};
  let user;
  if (email){
    const r = await db.query('SELECT * FROM users WHERE lower(email) = lower($1)', [String(email || '').trim()]);
    user = r.rows[0];
  } else {
    const r = await db.query('SELECT * FROM users WHERE id = $1', [String(userId || '')]);
    user = r.rows[0];
  }
  if (!user || !bcrypt.compareSync(String(pin || ''), user.pin_hash)){
    return res.status(401).json({ error: 'invalid_credentials' });
  }
  req.session.user = publicUser(user);
  res.json({ user: req.session.user });
}));
app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});
app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.session.user }));

/* ---------- menú ---------- */
app.get('/api/menu', requireAuth, asyncRoute(async (req, res) => {
  const r = await db.query('SELECT id, name, price FROM menu ORDER BY id');
  res.json(r.rows);
}));
app.put('/api/menu', requireRole('admin'), asyncRoute(async (req, res) => {
  const items = Array.isArray(req.body) ? req.body : [];
  const clean = items
    .map(m => ({ name: String(m.name || '').trim(), price: round2(parseFloat(m.price)) }))
    .filter(m => m.name && !isNaN(m.price) && m.price >= 0);
  if (!clean.length) return res.status(400).json({ error: 'empty_menu' });
  await db.query('DELETE FROM menu');
  for (const m of clean) await db.query('INSERT INTO menu (name, price) VALUES ($1, $2)', [m.name, m.price]);
  const r = await db.query('SELECT id, name, price FROM menu ORDER BY id');
  res.json(r.rows);
}));

/* ---------- usuarios (admin) ---------- */
app.get('/api/admin/users', requireRole('admin'), asyncRoute(async (req, res) => {
  const r = await db.query('SELECT id, name, role, email FROM users ORDER BY role, name');
  res.json(r.rows);
}));
app.put('/api/admin/users', requireRole('admin'), asyncRoute(async (req, res) => {
  const items = Array.isArray(req.body) ? req.body : [];
  for (const u of items){
    const name = String(u.name || '').trim();
    if (!name) continue;
    const email = String(u.email || '').trim();
    try {
      if (u.pin && /^[0-9]{4,6}$/.test(String(u.pin))){
        await db.query(
          'UPDATE users SET name = $1, email = $2, pin_hash = $3 WHERE id = $4',
          [name, email || null, bcrypt.hashSync(String(u.pin), 10), u.id]
        );
      } else {
        await db.query('UPDATE users SET name = $1, email = $2 WHERE id = $3', [name, email || null, u.id]);
      }
    } catch (e){
      if (e && e.code === '23505'){
        return res.status(400).json({ error: 'duplicate_email', email });
      }
      throw e;
    }
  }
  const r = await db.query('SELECT id, name, role, email FROM users ORDER BY role, name');
  res.json(r.rows);
}));

/* ---------- ajustes ---------- */
app.put('/api/settings/business', requireRole('admin'), asyncRoute(async (req, res) => {
  const name = String((req.body || {}).business || '').trim();
  if (!name) return res.status(400).json({ error: 'empty_name' });
  await db.setSetting('business', name);
  res.json({ business: name });
}));

/* ---------- tickets ---------- */
app.post('/api/tickets', requireRole('caja'), asyncRoute(async (req, res) => {
  const { items, note } = req.body || {};
  const rawList = Array.isArray(items) ? items : [];
  const clean = [];
  for (const it of rawList){
    const name = String((it && it.name) || '').trim();
    if (!name) continue;
    const p = parseFloat(it && it.price);
    if (isNaN(p) || p < 0) return res.status(400).json({ error: 'invalid_price' });
    const q = Math.max(1, parseInt(it && it.qty, 10) || 1);
    clean.push({ name, price: round2(p), qty: q });
  }
  if (!clean.length) return res.status(400).json({ error: 'missing_items' });

  const number = parseInt(await db.getSetting('next_number', '1'), 10);
  const code = await genCode();
  const total = round2(clean.reduce((s, it) => s + round2(it.price * it.qty), 0));
  const createdAt = new Date().toISOString();
  const user = req.session.user;

  await db.query(
    `INSERT INTO tickets (code, number, items, note, total, created_by, created_by_name, created_at, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'valido')`,
    [code, number, JSON.stringify(clean), String(note || '').trim(), total, user.id, user.name, createdAt]
  );
  await db.setSetting('next_number', String(number + 1));

  const r = await db.query('SELECT * FROM tickets WHERE code = $1', [code]);
  res.status(201).json(rowToTicket(r.rows[0]));
}));

app.get('/api/tickets/mine', requireAuth, asyncRoute(async (req, res) => {
  const user = req.session.user;
  let r;
  if (user.role === 'caja'){
    r = await db.query('SELECT * FROM tickets WHERE created_by = $1 ORDER BY number DESC', [user.id]);
  } else if (user.role === 'entrega'){
    r = await db.query('SELECT * FROM tickets WHERE used_by = $1 ORDER BY used_at DESC', [user.id]);
  } else {
    r = await db.query('SELECT * FROM tickets ORDER BY number DESC');
  }
  const mapper = user.role === 'entrega' ? rowToTicketForEntrega : rowToTicket;
  res.json(r.rows.map(mapper));
}));

app.get('/api/tickets/lookup/:code', requireRole('entrega', 'admin'), asyncRoute(async (req, res) => {
  const r = await db.query('SELECT * FROM tickets WHERE code = $1', [req.params.code.toUpperCase()]);
  if (!r.rows.length) return res.status(404).json({ error: 'not_found' });
  const mapper = req.session.user.role === 'entrega' ? rowToTicketForEntrega : rowToTicket;
  res.json(mapper(r.rows[0]));
}));

app.post('/api/tickets/:code/redeem', requireRole('entrega'), asyncRoute(async (req, res) => {
  const code = req.params.code.toUpperCase();
  const user = req.session.user;
  const usedAt = new Date().toISOString();
  const upd = await db.query(
    `UPDATE tickets SET status='entregado', used_by=$1, used_by_name=$2, used_at=$3
     WHERE code = $4 AND status = 'valido' RETURNING *`,
    [user.id, user.name, usedAt, code]
  );
  if (upd.rowCount === 0){
    const existing = await db.query('SELECT * FROM tickets WHERE code = $1', [code]);
    if (!existing.rows.length) return res.status(404).json({ error: 'not_found' });
    return res.status(409).json({ error: 'already_used', ticket: rowToTicketForEntrega(existing.rows[0]) });
  }
  res.json(rowToTicketForEntrega(upd.rows[0]));
}));

app.post('/api/tickets/:code/void', requireRole('admin'), asyncRoute(async (req, res) => {
  const code = req.params.code.toUpperCase();
  const upd = await db.query("UPDATE tickets SET status='anulado' WHERE code = $1 AND status = 'valido' RETURNING *", [code]);
  if (upd.rowCount === 0) return res.status(409).json({ error: 'cannot_void' });
  res.json(rowToTicket(upd.rows[0]));
}));

app.get('/api/tickets', requireRole('admin'), asyncRoute(async (req, res) => {
  const r = await db.query('SELECT * FROM tickets ORDER BY number DESC');
  res.json(r.rows.map(rowToTicket));
}));

app.get('/api/tickets/export.csv', requireRole('admin'), asyncRoute(async (req, res) => {
  const r = await db.query('SELECT * FROM tickets ORDER BY number ASC');
  const header = ['Numero','Codigo','Productos','Nota','Total','GeneradoPor','FechaGeneracion','Estado','EntregadoPor','FechaEntrega'];
  const lines = [header.join(',')];
  for (const t of r.rows){
    const productos = (t.items || []).map(it => it.name + (it.qty > 1 ? ' x' + it.qty : '')).join('; ');
    const vals = [t.number, t.code, productos, t.note || '', t.total, t.created_by_name, t.created_at, t.status, t.used_by_name || '', t.used_at || ''];
    lines.push(vals.map(v => {
      const s = String(v === null || v === undefined ? '' : v).replace(/"/g, '""');
      return /[",\n]/.test(s) ? `"${s}"` : s;
    }).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tickets.csv"');
  res.send(lines.join('\r\n'));
}));

/* ---------- vista pública (para el QR, sin login) ---------- */
app.get('/api/public/ticket/:code', asyncRoute(async (req, res) => {
  const business = await db.getSetting('business', 'Vida en Señas Villa Nueva');
  const r = await db.query('SELECT * FROM tickets WHERE code = $1', [req.params.code.toUpperCase()]);
  if (!r.rows.length) return res.status(404).json({ error: 'not_found', business });
  const t = rowToTicket(r.rows[0]);
  res.json({ business, ticket: { number: t.number, items: t.items, note: t.note, total: t.total, status: t.status, code: t.code } });
}));

/* ---------- resumen ---------- */
app.get('/api/summary', requireAuth, asyncRoute(async (req, res) => {
  const user = req.session.user;
  const all = (await db.query('SELECT * FROM tickets')).rows;
  const todays = all.filter(t => isToday(t.created_at));

  if (user.role === 'admin'){
    const vendidoHoy = todays.filter(t => t.status !== 'anulado').reduce((s, t) => s + t.total, 0);
    const totalHistorico = all.filter(t => t.status !== 'anulado').reduce((s, t) => s + t.total, 0);
    return res.json({
      ticketsHoy: todays.length,
      vendidoHoy: round2(vendidoHoy),
      entregadosHoy: todays.filter(t => t.status === 'entregado').length,
      pendientesHoy: todays.filter(t => t.status === 'valido').length,
      totalTickets: all.length,
      totalHistorico: round2(totalHistorico),
    });
  }
  if (user.role === 'caja'){
    const mineToday = todays.filter(t => t.created_by === user.id);
    const ventaHoy = mineToday.filter(t => t.status !== 'anulado').reduce((s, t) => s + t.total, 0);
    return res.json({
      ticketsHoy: mineToday.length,
      pendientes: mineToday.filter(t => t.status === 'valido').length,
      ventaHoy: round2(ventaHoy),
    });
  }
  const mineToday = all.filter(t => t.used_by === user.id && isToday(t.used_at));
  return res.json({
    validadosHoy: mineToday.length,
    pendientesGlobal: all.filter(t => t.status === 'valido').length,
    entregadosHoyGlobal: all.filter(t => t.status === 'entregado' && isToday(t.used_at)).length,
  });
}));

/* ---------- frontend estático ---------- */
const STATIC_FILES = new Set(['index.html', 'styles.css', 'app.js', 'qrcode-lib.js', 'logo.png']);
app.use((req, res, next) => {
  const name = req.path.replace(/^\//, '');
  if (STATIC_FILES.has(name)) return res.sendFile(path.join(__dirname, name));
  next();
});
app.use((req, res) => res.sendFile(path.join(__dirname, 'index.html')));

/* ---------- manejo de errores ---------- */
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'server_error' });
});

db.init()
  .then(() => {
    app.listen(PORT, () => console.log(`Vida en Señas — sistema de tickets escuchando en el puerto ${PORT}`));
  })
  .catch(err => {
    console.error('No se pudo inicializar la base de datos:', err.message);
    process.exit(1);
  });
