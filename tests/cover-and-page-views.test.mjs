import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import matter from 'gray-matter';
import { publish } from '../scripts/publish-obsidian.mjs';
import { articlePath, isLiveArticle, parsePageViewCount, readPageViews } from '../src/utils/page-views.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==', 'base64');
const image = (marker) => Buffer.concat([png, Buffer.from(marker)]);
const source = (body, { slug = 'fictional-post', cover, published = true } = {}) =>
  `---\ntitle: 虚构文章\ndescription: 虚构的文章简介\npubDate: 2026-12-10\ncategory: 虚构分类\ntags: []\nslug: ${slug}\npublish: ${published}\n${cover === undefined ? '' : `cover: ${JSON.stringify(cover)}\n`}---\n\n${body}`;

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-cover-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const vault = path.join(temp, 'vault');
  const blog = path.join(vault, '个人博客');
  const generated = path.join(temp, 'site/src/content/blog/generated');
  await fs.mkdir(path.join(blog, 'assets'), { recursive: true });
  await fs.mkdir(generated, { recursive: true });
  await fs.writeFile(path.join(vault, '私人笔记.md'), '不得公开');
  return { vault, blog, generated, project: path.join(temp, 'site') };
}

async function output(f, slug = 'fictional-post') {
  return matter(await fs.readFile(path.join(f.generated, `${slug}.md`), 'utf8'));
}

test('body first image becomes cover; only referenced images are copied and reused', async (t) => {
  const f = await fixture(t);
  const file = path.join(f.blog, '虚构文章.md');
  await fs.writeFile(path.join(f.blog, 'assets/首图.png'), image('first'));
  await fs.writeFile(path.join(f.blog, 'assets/未引用.png'), image('unused'));
  await fs.writeFile(file, source('一段文字。\n\n![[首图.png]]\n\n![重复](assets/首图.png)'));
  await publish({ vault: f.vault, project: f.project, build: false });
  const post = await output(f);
  assert.match(post.data.cover, /^\.\/assets\/fictional-post\/[a-f0-9]{10}\.png$/);
  assert.equal((await fs.readdir(path.join(f.generated, 'assets/fictional-post'))).length, 1);
  assert.equal(post.content.match(/assets\/fictional-post\//g)?.length, 2);
  assert.doesNotMatch(JSON.stringify(await fs.readdir(f.generated)), /未引用|私人笔记/);
  await fs.writeFile(file, source('文章更新后没有图片。'));
  await publish({ vault: f.vault, project: f.project, build: false });
  assert.equal((await output(f)).data.cover, undefined);
  await assert.rejects(fs.access(path.join(f.generated, 'assets/fictional-post')), { code: 'ENOENT' });
});

test('explicit cover works without body image, wins over first image, and old assets disappear', async (t) => {
  const f = await fixture(t);
  const file = path.join(f.blog, '虚构文章.md');
  await fs.writeFile(path.join(f.blog, 'assets/封面 中文.png'), image('cover'));
  await fs.writeFile(path.join(f.blog, 'assets/正文.png'), image('body'));
  await fs.writeFile(file, source('这里只有正文，没有正文插图。', { cover: '![[封面 中文.png]]' }));
  await publish({ vault: f.vault, project: f.project, build: false });
  assert.ok((await output(f)).data.cover);
  assert.equal((await fs.readdir(path.join(f.generated, 'assets/fictional-post'))).length, 1);

  await fs.writeFile(file, source('![[正文.png]]\n\n正文。', { cover: '![[封面 中文.png]]' }));
  await publish({ vault: f.vault, project: f.project, build: false });
  const first = await output(f);
  assert.notEqual(first.data.cover, first.content.match(/\.\/assets\/fictional-post\/[^)]+/)[0]);
  assert.equal((await fs.readdir(path.join(f.generated, 'assets/fictional-post'))).length, 2);

  await fs.writeFile(path.join(f.blog, 'assets/封面 中文.png'), image('new-cover'));
  await publish({ vault: f.vault, project: f.project, build: false });
  assert.notEqual((await output(f)).data.cover, first.data.cover);
  assert.equal((await fs.readdir(path.join(f.generated, 'assets/fictional-post'))).length, 2);

  await fs.writeFile(file, source('![[正文.png]]\n\n正文。', { cover: '' }));
  await publish({ vault: f.vault, project: f.project, build: false });
  const second = await output(f);
  assert.equal(second.data.cover, first.content.match(/\.\/assets\/fictional-post\/[^)]+/)[0]);
  assert.equal((await fs.readdir(path.join(f.generated, 'assets/fictional-post'))).length, 1);

  await fs.writeFile(file, source('草稿图片不应复制。\n\n![[正文.png]]', { published: false }));
  await publish({ vault: f.vault, project: f.project, build: false });
  assert.deepEqual(await fs.readdir(f.generated), []);
});

test('root and nested assets resolve predictably; same-named local image wins', async (t) => {
  const f = await fixture(t);
  const nested = path.join(f.blog, '随笔');
  await fs.mkdir(path.join(nested, 'assets'), { recursive: true });
  await fs.writeFile(path.join(f.blog, 'assets/同名.png'), image('root'));
  await fs.writeFile(path.join(nested, 'assets/同名.png'), image('local'));
  await fs.writeFile(path.join(f.blog, 'assets/共享.png'), image('shared'));
  await fs.writeFile(path.join(nested, 'assets/子目录.png'), image('nested'));
  const file = path.join(nested, '文章.md');
  await fs.writeFile(file, source('![[同名.png]]\n\n![[../assets/共享.png]]\n\n![路径](assets/子目录.png)'));
  await publish({ vault: f.vault, project: f.project, build: false });
  const files = await fs.readdir(path.join(f.generated, 'assets/fictional-post'));
  assert.equal(files.length, 3);
  assert.ok(files.includes(`${(await import('node:crypto')).createHash('sha256').update(image('local')).digest('hex').slice(0, 10)}.png`));
  assert.ok(!files.includes(`${(await import('node:crypto')).createHash('sha256').update(image('root')).digest('hex').slice(0, 10)}.png`));
  await fs.writeFile(file, source('![[共享.png]]\n\n正文。', { cover: '../assets/共享.png' }));
  await publish({ vault: f.vault, project: f.project, build: false });
  assert.equal((await fs.readdir(path.join(f.generated, 'assets/fictional-post'))).length, 1);
  assert.ok((await output(f)).data.cover);
});

test('unsafe and missing covers fail without replacing last published result', async (t) => {
  const f = await fixture(t);
  const file = path.join(f.blog, '虚构文章.md');
  await fs.writeFile(path.join(f.blog, 'assets/安全.png'), image('safe'));
  await fs.writeFile(file, source('安全正文。', { cover: 'assets/安全.png' }));
  await publish({ vault: f.vault, project: f.project, build: false });
  const before = await fs.readFile(path.join(f.generated, 'fictional-post.md'), 'utf8');
  await fs.writeFile(path.join(f.vault, '私人图片.png'), image('private'));
  await fs.symlink(path.join(f.vault, '私人图片.png'), path.join(f.blog, 'assets/偷取.png'));
  for (const cover of ['assets/偷取.png', '../私人图片.png', 'https://example.com/封面.png', '不存在.png']) {
    await fs.writeFile(file, source('安全正文。', { cover }));
    await assert.rejects(() => publish({ vault: f.vault, project: f.project, build: false }));
    assert.equal(await fs.readFile(path.join(f.generated, 'fictional-post.md'), 'utf8'), before);
  }
  await fs.writeFile(file, source('无效封面但未发布。', { cover: '不存在.png', published: false }));
  assert.equal((await publish({ vault: f.vault, project: f.project, build: false })).count, 0);
});

test('page view paths ignore query and hash, parse formatted counts, and separate missing from zero', async () => {
  const path = articlePath('中文-article');
  assert.equal(path, '/blog/%E4%B8%AD%E6%96%87-article/');
  assert.equal(isLiveArticle(new URL(`https://caihuaplus.github.io${path}?ref=test#section`), path), true);
  assert.equal(isLiveArticle(new URL(`http://localhost:4321${path}`), path), false);
  assert.equal(isLiveArticle(new URL('https://caihuaplus.github.io/blog/other/'), path), false);
  for (const [raw, expected] of [['0', 0], ['1,360', 1360], ['12 345', 12345], ['1\u202f234', 1234], ['1.234', 1234], [42, 42], ['1,23', null], ['-', null], ['1.2', null]]) {
    assert.equal(parsePageViewCount(raw), expected);
  }
  const calls = [];
  const fetcher = async (url) => { calls.push(url); return { ok: true, status: 200, json: async () => ({ count: '1,360' }) }; };
  assert.deepEqual(await readPageViews(path, fetcher), { status: 'ok', count: 1360 });
  assert.equal(calls[0], 'https://caihuaplus.goatcounter.com/counter/%2Fblog%2F%25E4%25B8%25AD%25E6%2596%2587-article.json?start=2026-12-09');
  await readPageViews(articlePath('review-why-do-i-do-that'), fetcher);
  assert.equal(calls[1], 'https://caihuaplus.goatcounter.com/counter/%2Fblog%2Freview-why-do-i-do-that.json?start=2026-12-09');
  assert.deepEqual(await readPageViews(path, async () => ({ status: 404 })), { status: 'missing' });
  assert.deepEqual(await readPageViews(path, async () => ({ ok: true, status: 200, json: async () => ({ count: '0' }) })), { status: 'ok', count: 0 });
  assert.deepEqual(await readPageViews(path, async () => { throw new Error('network'); }), { status: 'error' });
  assert.deepEqual(await readPageViews(path, async () => ({ ok: false, status: 403 })), { status: 'error' });
  assert.deepEqual(await readPageViews(path, async () => ({ ok: true, status: 200, json: async () => ({ count: 'invalid' }) })), { status: 'error' });
});
