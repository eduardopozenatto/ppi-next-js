const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { test } = require('node:test');

test('persiste fotos de perfil e estoque no Storage ou no banco, inclusive em uma nova sessão', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  const objects = new Map();
  let readable = true;
  let beforeUploadReply;
  const key = 'sb_secret_storage_fixture';
  const objectPrefix = '/storage/v1/object/';
  const publicPrefix = objectPrefix + 'public/';
  const publicBucket = publicPrefix + 'items/items/';
  const storage = createServer(async (req, res) => {
    if (req.url.startsWith(publicPrefix) && ['GET', 'HEAD'].includes(req.method)) {
      const file = objects.get(req.url.slice(publicPrefix.length));
      if (!readable || !file || req.headers.authorization || req.headers.apikey) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': file.mime }).end(file.contents);
      return;
    }
    if (!req.url.startsWith(objectPrefix) || req.headers.apikey !== key || req.headers.authorization) {
      res.writeHead(401).end();
      return;
    }
    const file = req.url.slice(objectPrefix.length);
    if (req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      objects.set(file, { mime: req.headers['content-type'], contents: Buffer.concat(chunks) });
      await beforeUploadReply?.();
      res.writeHead(201).end();
    } else if (req.method === 'DELETE') {
      objects.delete(file);
      res.writeHead(200).end();
    } else {
      res.writeHead(405).end();
    }
  }).listen(0, '127.0.0.1');
  await once(storage, 'listening');
  t.after(() => new Promise(resolve => storage.close(resolve)));
  process.env.SUPABASE_URL = `http://127.0.0.1:${storage.address().port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = key;
  process.env.JWT_SECRET = 'segredo-local-imagem-estoque';
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const { prisma } = require('../src/config/database.ts');
  const { signToken } = require('../src/utils/jwt.ts');
  const { hashPassword } = require('../src/utils/crypto.ts');
  const password = 'senha-local-das-fotos';
  const app = require('../src/app.ts').default.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const prefix = randomUUID();

  t.after(async () => {
    await new Promise(resolve => app.close(resolve));
    await prisma.inventoryItem.deleteMany({ where: { category: { name: prefix } } });
    await prisma.category.deleteMany({ where: { name: prefix } });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });
  const category = await prisma.category.create({ data: { name: prefix } });
  const item = await prisma.inventoryItem.create({
    data: { name: prefix, categoryId: category.id, quantity: 5, availableQuantity: 4 },
  });
  async function account(name, permissions) {
    const tag = await prisma.tag.create({ data: { name: prefix + name, color: '#123456', description: '', permissions } });
    return prisma.user.create({ data: { name, email: prefix + name + '@example.test', password: await hashPassword(password), tagId: tag.id } });
  }
  const editor = await account('estoque', { manipular_estoque: true });
  const reader = await account('aluno', {});
  const base = `http://127.0.0.1:${app.address().port}`;
  const authApi = base + '/api/auth';
  const api = base + '/api/inventory';
  const publicUrl = path => new URL(path, base);
  const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Kv0sAAAAASUVORK5CYII=', 'base64');
  function upload({ user = editor, id = item.id, mime = 'image/png', contents = photo } = {}) {
    const body = new FormData();
    body.append('image', new Blob([contents], { type: mime }), 'Imagem com espaços.png');
    return fetch(`${api}/${id}/image`, { method: 'POST', body, headers: { Cookie: 'token=' + signToken(user.id) } });
  }
  assert.equal((await upload({ user: reader })).status, 403);
  const invalid = await upload({ mime: 'image/svg+xml' });
  assert.equal(invalid.status, 415);
  assert.match((await invalid.json()).message, /JPEG, PNG, WebP ou GIF/);
  const oversized = await upload({ contents: Buffer.alloc(5 * 1024 * 1024 + 1) });
  assert.equal(oversized.status, 413);
  assert.match((await oversized.json()).message, /5 MB/);
  assert.equal((await upload({ id: randomUUID() })).status, 404);
  assert.equal(objects.size, 0);

  const initial = await upload();
  assert.equal(initial.status, 200);
  const { data: first } = await initial.json();
  assert.ok(first.image.startsWith(process.env.SUPABASE_URL + publicBucket));
  assert.deepEqual(Buffer.from(await (await fetch(first.image)).arrayBuffer()), photo);
  assert.equal(objects.size, 1);

  readable = false;
  const fallback = await upload();
  assert.equal(fallback.status, 200);
  const { data: stored } = await fallback.json();
  assert.match(stored.image, /^\/uploads\/photos\//);
  const downloaded = await fetch(publicUrl(stored.image));
  assert.equal(downloaded.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), photo);
  assert.equal(objects.size, 1);
  assert.equal((await (await fetch(`${api}/${item.id}`)).json()).data.image, stored.image);

  async function login(user) {
    const response = await fetch(authApi + '/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: user.email, pass: password, tipo: 'local' }),
    });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  function uploadAvatar(cookie, bytes = photo) {
    const body = new FormData();
    body.append('avatar', new Blob([bytes], { type: 'image/png' }), 'Foto de perfil.png');
    return fetch(authApi + '/avatar', { method: 'POST', body, headers: cookie ? { Cookie: cookie } : {} });
  }

  assert.equal((await uploadAvatar()).status, 401);
  let cookie = await login(reader);
  assert.equal((await uploadAvatar(cookie, Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413);
  const portrait = await uploadAvatar(cookie);
  assert.equal(portrait.status, 200);
  const { data: { avatarUrl } } = await portrait.json();
  assert.match(avatarUrl, /^\/uploads\/photos\//);
  assert.deepEqual(Buffer.from(await (await fetch(publicUrl(avatarUrl))).arrayBuffer()), photo);
  assert.equal(await prisma.storedPhoto.count({ where: { userId: reader.id } }), 1);
  assert.equal(objects.size, 1);

  const logout = await fetch(authApi + '/logout', { method: 'POST', headers: { Cookie: cookie } });
  assert.equal(logout.status, 200);
  cookie = await login(reader);
  const profile = await fetch(authApi + '/me', { headers: { Cookie: cookie } });
  assert.equal((await profile.json()).data.avatarUrl, avatarUrl);
  assert.equal((await (await fetch(`${api}/${item.id}`, { headers: { Cookie: cookie } })).json()).data.image, stored.image);

  readable = true;
  const cloudPortrait = await uploadAvatar(cookie);
  assert.equal(cloudPortrait.status, 200);
  const { data: cloudUser } = await cloudPortrait.json();
  assert.match(cloudUser.avatarUrl, /\/public\/avatars\/avatars\//);
  assert.deepEqual(Buffer.from(await (await fetch(cloudUser.avatarUrl)).arrayBuffer()), photo);
  assert.equal((await fetch(publicUrl(avatarUrl))).status, 404);

  beforeUploadReply = async () => {
    await prisma.inventoryItem.update({ where: { id: item.id }, data: { image: stored.image + '?atualizada=1' } });
  };
  assert.equal((await upload()).status, 409);
  assert.equal(objects.size, 2);
  assert.equal((await fetch(publicUrl(stored.image))).status, 200);
  beforeUploadReply = undefined;

  const retry = await upload();
  assert.equal(retry.status, 200);
  const { data: saved } = await retry.json();
  assert.equal(saved.id, first.id);
  assert.notEqual(saved.image, first.image);
  assert.equal(saved.quantity, 5);
  assert.equal(saved.availableQuantity, 4);
  assert.equal((await fetch(saved.image)).status, 200);
  assert.equal((await fetch(publicUrl(stored.image))).status, 404);
  assert.equal((await (await fetch(`${api}/${item.id}`)).json()).data.image, saved.image);
});
