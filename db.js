// db.js — capa de datos usando PostgreSQL (pensado para un proyecto gratuito
// de Neon: https://neon.tech). Todas las funciones son asíncronas.
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL){
  console.error('\nFalta la variable de entorno DATABASE_URL.');
  console.error('Creá una base de datos Postgres gratuita en https://neon.tech, copiá su');
  console.error('connection string y ponela en un archivo .env como:');
  console.error('  DATABASE_URL=postgresql://usuario:password@host/dbname?sslmode=require\n');
  process.exit(1);
}

const isLocal = /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: false },
});

async function query(text, params){
  return pool.query(text, params);
}

async function getSetting(key, fallback){
  const r = await query('SELECT value FROM settings WHERE key = $1', [key]);
  return r.rows.length ? r.rows[0].value : fallback;
}
async function setSetting(key, value){
  await query(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [key, String(value)]
  );
}

async function init(){
  await query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin','caja','entrega')),
      pin_hash TEXT NOT NULL,
      email TEXT
    );
  `);
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;`);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (lower(email)) WHERE email IS NOT NULL;`);
  await query(`
    CREATE TABLE IF NOT EXISTS menu (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      price DOUBLE PRECISION NOT NULL
    );
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS tickets (
      code TEXT PRIMARY KEY,
      number INTEGER NOT NULL,
      item TEXT,
      note TEXT,
      qty INTEGER,
      price DOUBLE PRECISION,
      items JSONB,
      total DOUBLE PRECISION NOT NULL,
      created_by TEXT NOT NULL,
      created_by_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL DEFAULT 'valido' CHECK (status IN ('valido','entregado','anulado')),
      used_by TEXT,
      used_by_name TEXT,
      used_at TIMESTAMPTZ
    );
  `);
  // Migración: los tickets ahora guardan una lista de comidas (`items`, JSONB)
  // en vez de un solo producto por ticket, para que Caja pueda agregar más de
  // una comida al mismo pedido/QR. Las columnas antiguas (item/qty/price) se
  // vuelven opcionales y se usan solo para rellenar `items` en tickets que ya
  // existían antes de este cambio.
  await query(`ALTER TABLE tickets ADD COLUMN IF NOT EXISTS items JSONB;`);
  await query(`ALTER TABLE tickets ALTER COLUMN item DROP NOT NULL;`);
  await query(`ALTER TABLE tickets ALTER COLUMN qty DROP NOT NULL;`);
  await query(`ALTER TABLE tickets ALTER COLUMN price DROP NOT NULL;`);
  await query(`
    UPDATE tickets
    SET items = jsonb_build_array(jsonb_build_object('name', item, 'price', price, 'qty', qty))
    WHERE items IS NULL AND item IS NOT NULL;
  `);
  await query(`UPDATE tickets SET items = '[]'::jsonb WHERE items IS NULL;`);

  const seeded = await getSetting('seeded', null);
  if (!seeded){
    await setSetting('business', 'Vida en Señas Villa Nueva');
    await setSetting('next_number', '1');

    const defaultUsers = [
      ['admin', 'Administrador', 'admin', '1234', null],
      ['caja1', 'Caja 1', 'caja', '1111', 'caja1@vidaensenas.com'],
      ['caja2', 'Caja 2', 'caja', '2222', 'caja2@vidaensenas.com'],
      ['entrega1', 'Entrega 1', 'entrega', '3333', 'entrega1@vidaensenas.com'],
      ['entrega2', 'Entrega 2', 'entrega', '4444', 'entrega2@vidaensenas.com'],
    ];
    for (const [id, name, role, pin, email] of defaultUsers){
      await query(
        'INSERT INTO users (id, name, role, pin_hash, email) VALUES ($1, $2, $3, $4, $5)',
        [id, name, role, bcrypt.hashSync(pin, 10), email]
      );
    }

    const defaultMenu = [
      ['Plato de comida', 25],
      ['Bebida', 10],
      ['Postre', 8],
      ['Boleto de entrada', 15],
    ];
    for (const [name, price] of defaultMenu){
      await query('INSERT INTO menu (name, price) VALUES ($1, $2)', [name, price]);
    }

    await setSetting('seeded', '1');
    console.log('Base de datos inicializada con usuarios, menú y PIN por defecto.');
  }

  // Migración: asigna un correo por defecto a los usuarios de Caja/Entrega que
  // ya existían antes de este cambio y todavía no tienen correo asignado.
  const defaultEmails = {
    caja1: 'caja1@vidaensenas.com',
    caja2: 'caja2@vidaensenas.com',
    entrega1: 'entrega1@vidaensenas.com',
    entrega2: 'entrega2@vidaensenas.com',
  };
  for (const [id, email] of Object.entries(defaultEmails)){
    await query('UPDATE users SET email = $2 WHERE id = $1 AND email IS NULL', [id, email]);
  }
}

module.exports = { query, getSetting, setSetting, init, pool };
