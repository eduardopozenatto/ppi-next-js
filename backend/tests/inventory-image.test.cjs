const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { test } = require('node:test');

test('envia fotos de estoque e preserva o item e a foto anterior quando o envio falha', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  const objects = new Map();
  let readable = true;
  let beforeUploadReply;
  const key = 'sb_secret_storage_fixture';
  const bucket = '/storage/v1/object/items/items/';
  const publicBucket = '/storage/v1/object/public/items/items/';
  const storage = createServer(async (req, res) => {
    if (req.url.startsWith(publicBucket) && ['GET', 'HEAD'].includes(req.method)) {
      const file = objects.get(req.url.slice(publicBucket.length));
      if (!readable || !file || req.headers.authorization || req.headers.apikey) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': file.mime }).end(file.contents);
      return;
    }
    if (!req.url.startsWith(bucket) || req.headers.apikey !== key || req.headers.authorization) {
      res.writeHead(401).end();
      return;
    }
    const file = req.url.slice(bucket.length);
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
    return prisma.user.create({ data: { name, email: prefix + name + '@example.test', password: 'fixture', tagId: tag.id } });
  }
  const editor = await account('estoque', { manipular_estoque: true });
  const reader = await account('aluno', {});
  const api = `http://127.0.0.1:${app.address().port}/api/inventory`;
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
  const failed = await upload();
  assert.equal(failed.status, 502);
  assert.match((await failed.json()).message, /acesso público/);
  assert.equal(objects.size, 1);
  assert.equal((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).image, first.image);

  readable = true;
  beforeUploadReply = async () => {
    await prisma.inventoryItem.update({ where: { id: item.id }, data: { image: first.image + '?atualizada=1' } });
  };
  assert.equal((await upload()).status, 409);
  assert.equal(objects.size, 1);
  beforeUploadReply = undefined;

  const retry = await upload();
  assert.equal(retry.status, 200);
  const { data: saved } = await retry.json();
  assert.equal(saved.id, first.id);
  assert.notEqual(saved.image, first.image);
  assert.equal(saved.quantity, 5);
  assert.equal(saved.availableQuantity, 4);
  assert.equal((await fetch(saved.image)).status, 200);
  assert.equal((await (await fetch(`${api}/${item.id}`)).json()).data.image, saved.image);
});
