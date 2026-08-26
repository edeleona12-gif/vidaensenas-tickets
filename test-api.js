// Prueba de integración end-to-end contra el servidor real (HTTP), sin mocks.
const assert = require('assert');
const BASE = 'http://localhost:3311';

function makeClient(){
  let cookie = '';
  async function call(method, path, body){
    const opts = { method, headers: {} };
    if (cookie) opts.headers['Cookie'] = cookie;
    if (body !== undefined){ opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const res = await fetch(BASE + path, opts);
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) data = await res.json();
    else data = await res.text();
    return { status: res.status, data };
  }
  return { call };
}

async function main(){
  // ---- login as caja1, create a ticket ----
  const caja1 = makeClient();
  let r = await caja1.call('POST', '/api/login', { userId: 'caja1', pin: 'wrong' });
  assert.strictEqual(r.status, 401, 'wrong pin rejected');

  r = await caja1.call('POST', '/api/login', { userId: 'caja1', pin: '1111' });
  assert.strictEqual(r.status, 200, 'caja1 logs in');
  assert.strictEqual(r.data.user.role, 'caja');

  r = await caja1.call('GET', '/api/menu');
  assert.ok(r.data.length >= 1, 'menu has items');

  r = await caja1.call('POST', '/api/tickets', { item: 'Plato de comida', price: 25, qty: 2, note: 'sin cebolla' });
  assert.strictEqual(r.status, 201, 'ticket created');
  const ticket = r.data;
  assert.strictEqual(ticket.total, 50, 'total = 25 * 2');
  assert.strictEqual(ticket.status, 'valido');
  console.log('OK: ticket created', ticket.code, ticket.total);

  // entrega cannot create tickets
  const entrega1 = makeClient();
  await entrega1.call('POST', '/api/login', { userId: 'entrega1', pin: '3333' });
  r = await entrega1.call('POST', '/api/tickets', { item: 'x', price: 1, qty: 1 });
  assert.strictEqual(r.status, 403, 'entrega cannot create tickets (role-based 403)');

  // caja cannot redeem
  r = await caja1.call('POST', '/api/tickets/' + ticket.code + '/redeem');
  assert.strictEqual(r.status, 403, 'caja cannot redeem tickets (role separation enforced)');

  // public ticket view works without auth
  const anon = makeClient();
  r = await anon.call('GET', '/api/public/ticket/' + ticket.code);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.ticket.status, 'valido');
  console.log('OK: public ticket view works without login');

  // entrega redeems
  r = await entrega1.call('GET', '/api/tickets/lookup/' + ticket.code);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.status, 'valido');

  r = await entrega1.call('POST', '/api/tickets/' + ticket.code + '/redeem');
  assert.strictEqual(r.status, 200, 'redeem succeeds');
  assert.strictEqual(r.data.status, 'entregado');
  console.log('OK: ticket redeemed by', r.data.usedByName);

  // second redemption attempt is blocked (race-safe atomic UPDATE)
  const entrega2 = makeClient();
  await entrega2.call('POST', '/api/login', { userId: 'entrega2', pin: '4444' });
  r = await entrega2.call('POST', '/api/tickets/' + ticket.code + '/redeem');
  assert.strictEqual(r.status, 409, 'second redemption blocked with 409');
  assert.strictEqual(r.data.error, 'already_used');
  console.log('OK: double redemption blocked at the database level');

  // concurrent redemption race: fire 5 simultaneous redeem calls at a second ticket, exactly one must win
  r = await caja1.call('POST', '/api/tickets', { item: 'Bebida', price: 10, qty: 1 });
  const ticket2 = r.data;
  const racers = await Promise.all(Array.from({ length: 5 }, () => entrega1.call('POST', '/api/tickets/' + ticket2.code + '/redeem')));
  const wins = racers.filter(x => x.status === 200).length;
  const conflicts = racers.filter(x => x.status === 409).length;
  assert.strictEqual(wins, 1, 'exactly one concurrent redeem call wins');
  assert.strictEqual(conflicts, 4, 'the other four are correctly rejected');
  console.log('OK: concurrency race handled correctly (1 win, 4 rejected)');

  // admin sees everything, exports CSV, edits menu
  const admin = makeClient();
  await admin.call('POST', '/api/login', { userId: 'admin', pin: '1234' });
  r = await admin.call('GET', '/api/tickets');
  assert.ok(r.data.length >= 2);
  r = await admin.call('GET', '/api/tickets/export.csv');
  assert.strictEqual(r.status, 200);
  assert.ok(String(r.data).includes(ticket.code), 'CSV contains the ticket code');
  console.log('OK: admin ticket list + CSV export');

  r = await admin.call('PUT', '/api/menu', [{ name: 'Tamal', price: 12 }]);
  assert.strictEqual(r.status, 200);
  assert.ok(r.data.some(m => m.name === 'Tamal'));
  console.log('OK: admin updated the menu');

  // caja cannot edit menu/users (403)
  r = await caja1.call('PUT', '/api/menu', [{ name: 'x', price: 1 }]);
  assert.strictEqual(r.status, 403, 'caja cannot edit the menu');

  // logout then verify session cleared
  await admin.call('POST', '/api/logout');
  r = await admin.call('GET', '/api/tickets');
  assert.strictEqual(r.status, 401, 'session cleared after logout');
  console.log('OK: logout clears session');

  console.log('\nALL API TESTS PASSED');
}

main().catch(err => { console.error('TEST FAILED:', err); process.exit(1); });
