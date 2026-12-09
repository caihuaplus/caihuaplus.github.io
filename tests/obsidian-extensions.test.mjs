import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import matter from 'gray-matter';
import { publish } from '../scripts/publish-obsidian.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'blog-extensions-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const vault = path.join(root, 'vault');
  const blog = path.join(vault, '个人博客');
  const project = path.join(root, 'site');
  await fs.mkdir(blog, { recursive: true });
  return { vault, blog, project, file: path.join(blog, '虚构文章.md'), output: path.join(project, 'src/content/blog/generated/fictional-post.md') };
}

function source(body, { description = '""', published = true } = {}) {
  return `---\ntitle: 虚构文章\ndescription: ${description}\npubDate: 2026-12-09\ncategory: 虚构分类\ntags: []\nslug: fictional-post\npublish: ${published}\n---\n\n${body}`;
}

function contrastRatio(foreground, background) {
  const luminance = (hex) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function convert(f, body, options) {
  const original = source(body, options);
  await fs.writeFile(f.file, original);
  await publish({ vault: f.vault, project: f.project, build: false });
  assert.equal(await fs.readFile(f.file, 'utf8'), original);
  return await fs.readFile(f.output, 'utf8');
}

test('four hex colors render safely in prose, emphasis and ordinary quotes; description stays plain', async (t) => {
  const f = await fixture(t);
  const output = await convert(f, [
    '第一段 <font color="#c00000">红色 **重点**</font> 与 <font color="#1f497d">蓝色</font>。',
    '',
    '> 普通引用中有 <font color="#de7802">橙色*文字*</font>。',
    '',
    '还有 <font color="#6425d0">紫色</font>。',
  ].join('\n'));
  assert.equal((output.match(/class="obsidian-color"/g) ?? []).length, 4);
  assert.match(output, /<span class="obsidian-color"[^>]+>红色 \*\*重点\*\*<\/span>/);
  assert.match(output, /> 普通引用中有 <span class="obsidian-color"[^>]+>橙色\*文字\*<\/span>/);
  assert.doesNotMatch(output, /<font\b/i);
  assert.match(output, /--obsidian-color-light:#[0-9a-f]{6};--obsidian-color-dark:#[0-9a-f]{6}/);
  for (const match of output.matchAll(/--obsidian-color-light:(#[0-9a-f]{6});--obsidian-color-dark:(#[0-9a-f]{6})/g)) {
    assert.ok(contrastRatio(match[1], '#f1f2fc') >= 4.5);
    assert.ok(contrastRatio(match[2], '#3b3428') >= 4.5);
  }
  assert.equal(matter(output).data.description, '第一段 红色 重点 与 蓝色。');
});

test('five callout types retain titles, colored text, links and Markdown children', async (t) => {
  const f = await fixture(t);
  const output = await convert(f, [
    '正常的虚构正文。', '',
    '> [!note] 内容摘录',
    '> <font color="#c00000">彩色**重点**</font>与[外部链接](https://example.com)。', '',
    '> [!tip]', '> *提示文字*。', '',
    '> [!info] 更多信息', '> 信息内容。', '',
    '> [!warning] 注意事项', '> - 第一项', '> - 第二项', '',
    '> [!quote] 引文', '> 只是虚构引用。', '',
    '> 这是一段普通引用。',
  ].join('\n'));
  for (const type of ['note', 'tip', 'info', 'warning', 'quote']) {
    assert.match(output, new RegExp(`obsidian-callout-title--${type}`));
  }
  assert.match(output, /内容摘录<\/span>/);
  assert.match(output, /obsidian-callout-title--tip">提示<\/span>/);
  assert.match(output, /彩色\*\*重点\*\*<\/span>与\[外部链接\]\(https:\/\/example\.com\)/);
  assert.match(output, /> - 第一项/);
  assert.match(output, /> 这是一段普通引用。/);
  assert.doesNotMatch(output, /\[!(?:note|tip|info|warning|quote)\]/i);
});

test('unsafe HTML, unsupported colors and unbalanced font tags fail without replacing published output', async (t) => {
  const f = await fixture(t);
  await convert(f, '上一版安全正文。');
  const previous = await fs.readFile(f.output, 'utf8');
  for (const payload of [
    '<script>alert(1)</script>',
    '<iframe src="https://example.com"></iframe>',
    '<img src=x onerror=alert(1)>',
    '<font color="#c00000" onclick="alert(1)">文字</font>',
    '<font color="red">文字</font>',
    '<font color="var(--text)">文字</font>',
    '<font color="#c00000">未闭合',
    '</font>多余的结束标签',
    '<font color="#c00000">跨段落\n\n继续</font>',
    '> [!note] 不安全属性\n> <font color="#c00000" onmouseover="alert(1)">文字</font>',
  ]) {
    await fs.writeFile(f.file, source(`正常正文。\n\n${payload}`));
    await assert.rejects(() => publish({ vault: f.vault, project: f.project, build: false }), /虚构文章\.md: (只允许成对的|彩色文字的)/);
    assert.equal(await fs.readFile(f.output, 'utf8'), previous);
  }
});

test('unknown or foldable callouts fail explicitly without replacing the last good article', async (t) => {
  const f = await fixture(t);
  await convert(f, '上一版安全正文。');
  const previous = await fs.readFile(f.output, 'utf8');
  for (const [body, message] of [
    ['> [!constructor] 伪造类型\n> 内容。', /Callout 类型 constructor 暂不支持/],
    ['> [!note]- 折叠内容\n> 内容。', /折叠式 Callout 暂不支持/],
  ]) {
    await fs.writeFile(f.file, source(`正常正文。\n\n${body}`));
    await assert.rejects(() => publish({ vault: f.vault, project: f.project, build: false }), message);
    assert.equal(await fs.readFile(f.output, 'utf8'), previous);
  }
});

test('private links inside a callout are still rejected; ordinary Markdown and drafts remain unchanged', async (t) => {
  const f = await fixture(t);
  const ordinary = await convert(f, '# 标题\n\n普通**加粗**文字。');
  assert.match(ordinary, /普通\*\*加粗\*\*文字。/);
  await fs.writeFile(f.file, source('> [!note] 私人链接\n> [[不存在的私人笔记]]'));
  await assert.rejects(() => publish({ vault: f.vault, project: f.project, build: false }), /内部链接目标不在公开文章集中/);
  assert.equal(await fs.readFile(f.output, 'utf8'), ordinary);
  await fs.writeFile(path.join(f.blog, '未发布草稿.md'), source('<script>不应处理</script>', { published: false }));
  await fs.writeFile(f.file, source('仍可公开的普通正文。'));
  assert.equal((await publish({ vault: f.vault, project: f.project, build: false })).count, 1);
});
