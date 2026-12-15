// SPDX-License-Identifier: MIT
import { readFile, writeFile, rename, mkdtemp, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const endpoint = 'https://nodegram.cc/api/public/github-directory'
const maxBytes = 2 * 1024 * 1024
const targets = ['README.md', 'README.en.md']
const boards = ['weekly', 'growth', 'potential', 'readingRate', 'latest']
const labels = {
  zh: ['本周热门', '飙升频道', '潜力频道', '高阅读频道', '最新收录'],
  en: ['Trending this week', 'Fast risers', 'Ones to watch', 'High readership', 'Recently added'],
}

function check(ok, message) {
  if (!ok) throw new Error(message)
}

function fields(value, keys) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)),
    'Missing or unexpected API fields')
}
const count = n => Number.isSafeInteger(n) && n >= 0
const safeText = s => typeof s === 'string' && s.length > 0 && s.length <= 160 &&
  s === s.trim() && s.isWellFormed() &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}@＠]|(?:https?|tg):|www\.|[a-z0-9-]+\.[a-z]{2,}\b|(?:\d[ ()+-]*){7}|[a-z0-9_-]{25,}/iu.test(s.normalize('NFKC'))

export function validate(payload) {
  fields(payload, ['success', 'data'])
  const d = payload.data
  check(payload.success === true, 'API did not succeed')
  fields(d, ['version', 'updatedAt', 'stats', 'weeklyBasis', 'rankings', 'categories'])
  check(d.version === 1 && ['growth', 'subscribers'].includes(d.weeklyBasis), 'Unknown feed version or weekly basis')
  check(typeof d.updatedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(d.updatedAt) &&
    Number.isFinite(Date.parse(d.updatedAt)) &&
    new Date(d.updatedAt).toISOString() === d.updatedAt, 'Invalid source timestamp')
  fields(d.stats, ['channelCount', 'categoryCount', 'subscriberCount'])
  check(Object.values(d.stats).every(n => count(n) && n > 0), 'Empty or invalid totals')
  fields(d.rankings, boards)
  check(Array.isArray(d.categories) && d.categories.length === d.stats.categoryCount &&
    d.categories.length <= 100, 'Invalid category count')

  const known = new Map()
  const assigned = new Set()
  function validateRows(rows, max, category = false) {
    check(Array.isArray(rows) && rows.length <= max, 'Invalid list size')
    const seen = new Set()
    for (const row of rows) {
      const keys = ['username', 'title', 'url', 'subscriberCount', 'growth24h', 'growth7d', 'readingRate90d', 'description']
      fields(row, keys)
      const { username, title, url, subscriberCount, growth24h, growth7d, readingRate90d, description } = row
      check(typeof username === 'string' && /^[a-z0-9_]{5,32}$/i.test(username) && username.toLowerCase() !== 'joinchat' &&
        url === `https://nodegram.cc/channel/${username}`, 'Untrusted channel link')
      check(safeText(title) && safeText(description), 'Unsafe channel text')
      check(count(subscriberCount) && subscriberCount > 0 &&
        [growth24h, growth7d].every(n => n === null || Number.isSafeInteger(n)) &&
        (readingRate90d === null || (readingRate90d >= 0 && Number.isFinite(readingRate90d * 100) &&
          typeof readingRate90d === 'number')), 'Invalid channel metrics')

      const key = username.toLowerCase()
      const signature = JSON.stringify(keys.map(k => row[k]))
      check(!seen.has(key) && (!category || !assigned.has(key)), 'Duplicate channel')
      check(!known.has(key) || known.get(key).signature === signature, 'Inconsistent channel across sections')
      seen.add(key)
      if (category) assigned.add(key)
      known.set(key, { signature, subscriberCount })
    }
  }

  for (const key of boards) {
    validateRows(d.rankings[key], 10)
    check(d.rankings[key].length > 0, 'Unexpected empty ranking')
  }
  check(d.rankings.latest.length === Math.min(10, d.stats.channelCount), 'Truncated latest list')
  check(d.rankings.growth.every(r => r.growth24h > 0) &&
    d.rankings.potential.every(r => r.growth24h !== null && r.readingRate90d !== null) &&
    d.rankings.readingRate.every(r => r.readingRate90d !== null) &&
    (d.weeklyBasis === 'growth' ? d.rankings.weekly.every(r => r.growth7d > 0) :
      d.rankings.weekly.length <= 5), 'Ranking conflicts with its metrics')

  const slugs = new Set()
  let total = 0
  for (const c of d.categories) {
    fields(c, ['slug', 'name', 'url', 'channelCount', 'channels'])
    check(typeof c.slug === 'string' && /^[a-z0-9-]{1,120}$/.test(c.slug) && !slugs.has(c.slug) &&
      safeText(c.name) && c.name.length <= 120 && c.url === `https://nodegram.cc/category/${c.slug}`,
      'Invalid category or link')
    slugs.add(c.slug)
    check(count(c.channelCount), 'Invalid category size')
    validateRows(c.channels, Math.min(15, c.channelCount), true)
    check(c.channelCount === 0 || c.channels.length > 0, 'Missing picks')
    total += c.channelCount
  }
  const listedSubscriptions = [...known.values()].reduce((n, row) => n + row.subscriberCount, 0)
  check(total === d.stats.channelCount && assigned.size > 0 && known.size <= total &&
    listedSubscriptions <= d.stats.subscriberCount, 'Inconsistent directory totals')
  return {
    updatedAt: d.updatedAt,
    total, subscriptions: d.stats.subscriberCount, unique: known.size,
    boards: boards.map(key => d.rankings[key].length),
    categories: d.categories.map(c => [c.slug, c.channelCount, c.channels.length]),
  }
}

// Keep the last valid counts with the rendered files. Never infer them from display text.
const marker = summary => `<!-- nodegram-v1 ${JSON.stringify(summary)} -->`
function guard(previous, next) {
  const match = previous.match(/^<!-- nodegram-v1 (.+) -->$/m)
  check(match, 'Missing previous baseline')
  const old = JSON.parse(match[1])
  const stable = (before, after, tolerance = 0) => count(before) && count(after) &&
    (before === 0 || (after > 0 && after + tolerance >= before * 0.75))
  check(next.updatedAt >= old.updatedAt, 'Source timestamp moved backwards')
  check(stable(old.total, next.total) && stable(old.unique, next.unique) &&
    stable(old.subscriptions, next.subscriptions) && stable(old.categories.length, next.categories.length) &&
    old.boards.length === boards.length && old.boards.every((n, i) => stable(n, next.boards[i])),
    'Unexpected directory shrinkage')
  for (const [slug, count, picks] of old.categories) {
    const current = next.categories.find(c => c[0] === slug)
    check(current && stable(count, current[1], 1) && stable(picks, current[2], 1),
      'Category removed or unexpectedly reduced')
  }
}

// Entities are decoded as text, after GFM has identified table cells and links.
function escapeText(s) {
  return s.replace(/[\\|<>&`*_[\]{}()~!#$^:]/g, c => `&#${c.codePointAt(0)};`)
}

const number = n => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const growth = n => n === null ? '—' : (n > 0 ? '+' : '') + number(n)
const rate = n => n === null ? '—' : (n * 100).toFixed(2) + '%'
const anchor = id => `<a id="${id}"></a>`
const link = (label, url) => `[${label}](${url})`

function table(rows, zh, ranked = false) {
  if (!rows.length) return zh ? '本期暂无符合条件的频道。' : 'No eligible channels in this category yet.'
  return [
    zh ? '| 频道 | 订阅数 | 24 小时净增 | 7 日净增 | 阅读率 | 简介 |' :
      '| Channel | Subscribers | 24h change | 7d change | Read rate | About |',
    '| :--- | ---: | ---: | ---: | ---: | :--- |',
    ...rows.map((r, i) => [
      (ranked ? String(i + 1) + '. ' : '') + link(escapeText(r.title), r.url),
      number(r.subscriberCount), growth(r.growth24h),
      growth(r.growth7d), rate(r.readingRate90d), escapeText(r.description),
    ]).map(cells => `| ${cells.join(' | ')} |`),
  ].join('\n')
}

export function render(template, lang, d, summary, preview = false) {
  const zh = lang === 'zh'
  const labelsForBoards = labels[lang]
  const nav = boards.map((key, i) => link(labelsForBoards[i], '#rank-' + key.toLowerCase()))
  const topics = d.categories.map(c => link(escapeText(c.name), '#topic-' + c.slug))
  const rankings = boards.map((key, i) => {
    const rows = d.rankings[key]
    const heading = `## ${labelsForBoards[i]} · Top ${rows.length}`
    const fallback = key === 'weekly' && d.weeklyBasis === 'subscribers'
      ? (zh ? '本周正增长样本不足，暂按订阅数排列。' : 'Too few channels grew this week. Sorted by subscriber count.')
      : ''
    return [anchor('rank-' + key.toLowerCase()), heading, fallback, table(rows, zh, true)].filter(Boolean).join('\n\n')
  })
  const categories = d.categories.map(c => [
    anchor('topic-' + c.slug),
    `### ${escapeText(c.name)}`,
    table(c.channels, zh),
    link(zh ? `在 Nodegram 浏览全部「${escapeText(c.name)}」频道 →` :
      `Browse all ${escapeText(c.name)} channels →`, c.url) +
      '　·　' + link(zh ? '返回目录 ↑' : 'Back to contents ↑', '#index'),
  ].join('\n\n'))
  const values = {
    notice: !preview ? '' : zh
      ? '> **本地预览**　取自官网公开目录与站点地图。时间为公开目录中最近的资料更新记录。正式接口启用后，收录范围和排序可能变化。'
      : '> **Local preview** based on the public catalog and sitemap. The timestamp is the latest public catalog update. The live feed may differ in scope and order.',
    time: new Date(Date.parse(d.updatedAt) + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' '),
    unique: number(summary.unique),
    ...Object.fromEntries(Object.entries(d.stats).map(([k, v]) => [k, number(v)])),
    index: [nav.join(' · '), topics.join(' · ')].join('\n\n'),
    rankings: rankings.join('\n\n'), categories: categories.join('\n\n'),
  }
  const body = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    check(Object.hasOwn(values, key), 'Unknown template token')
    return values[key]
  }).trim().replace(/\n{3,}/g, '\n\n')
  return body + '\n\n' + marker(summary) + '\n'
}

function verifyMarkdown(text, d) {
  const lines = text.split('\n').filter(line => line.startsWith('|'))
  const sections = [...boards.map(key => d.rankings[key]), ...d.categories.map(c => c.channels)]
    .filter(rows => rows.length)
  const expected = sections.flat()
  check(!text.includes('{{') && lines.length === expected.length + 2 * sections.length &&
    lines.every(line => line.split('|').length === 8 && line.endsWith('|')), 'Broken Markdown table')
  const urls = [...text.matchAll(/\]\((https:\/\/nodegram\.cc\/channel\/[^)]+)\)/g)].map(m => m[1])
  check(urls.length === expected.length && urls.every((url, i) => expected[i].url === url),
    'Channel link mismatch')
  const anchors = [...text.matchAll(/<a id="([^"]+)"><\/a>/g)].map(m => m[1])
  check(anchors.length === new Set(anchors).size, 'Duplicate section anchor')
  for (const c of d.categories) check(text.includes(`](${c.url})`), 'Missing category link')
  for (const [, id] of text.matchAll(/\]\(#([^)]+)\)/g)) check(text.includes(anchor(id)), 'Broken section link')
}

async function fetchDirectory(fetchFn) {
  const response = await fetchFn(endpoint, {
    signal: AbortSignal.timeout(20000), redirect: 'error', headers: { accept: 'application/json' },
  })
  check(response.status === 200 && /^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? ''),
    'Directory request failed or returned non-JSON')
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    check(size <= maxBytes, 'Response too large')
    chunks.push(chunk)
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
}

async function readPrevious(path) {
  try { return await readFile(path, 'utf8') }
  catch (err) { if (err.code === 'ENOENT') return null; throw err }
}

export async function generate({ dir = root, fetchFn = fetch, previewPath, replace = rename } = {}) {
  const payload = previewPath ? JSON.parse(await readFile(previewPath, 'utf8')) : await fetchDirectory(fetchFn)
  const summary = validate(payload)
  const previous = await Promise.all(targets.map(name => readPrevious(join(dir, name))))
  check(previous.every(text => text === null) || previous.every(Boolean), 'Incomplete previous output')
  for (const text of previous) if (text !== null) guard(text, summary)

  const temp = await mkdtemp(join(dir, '.generate-'))
  const changed = []
  const installed = []
  try {
    for (const [i, lang] of ['zh', 'en'].entries()) {
      const template = await readFile(join(dir, 'templates', lang + '.md'), 'utf8')
      const result = render(template, lang, payload.data, summary, Boolean(previewPath))
      if (result === previous[i]) continue
      const path = join(temp, targets[i])
      await writeFile(path, result, { flag: 'wx' })
      const staged = await readFile(path, 'utf8')
      check(staged === result, 'Staged output changed')
      verifyMarkdown(staged, payload.data)
      if (previous[i] !== null) await writeFile(path + '.old', previous[i])
      changed.push(i)
    }
    for (const i of changed) {
      await replace(join(temp, targets[i]), join(dir, targets[i]))
      installed.push(i)
    }
  } catch (error) {
    for (const i of installed.reverse()) {
      if (previous[i] === null) await rm(join(dir, targets[i]))
      else await rename(join(temp, targets[i] + '.old'), join(dir, targets[i]))
    }
    throw error
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  return changed.map(i => targets[i])
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    check(args.length === 0 || (args.length === 2 && args[0] === '--preview' && args[1]),
      'Usage: node scripts/generate.mjs [--preview file.json]')
    const changed = await generate({ previewPath: args[1] })
    console.log(changed.length ? 'Updated ' + changed.join(', ') : 'Directory unchanged')
  } catch (error) {
    console.error('Generation failed.', error instanceof SyntaxError ? 'Invalid JSON' : error.message)
    process.exitCode = 1
  }
}
