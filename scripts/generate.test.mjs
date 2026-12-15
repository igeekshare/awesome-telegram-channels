// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generate, validate } from './generate.mjs'

function fixture() {
  const channels = Array.from({ length: 15 }, (_, i) => ({
    username: 'test_' + i, title: '测试 | [链接](x) <b> ' + i,
    url: 'https://nodegram.cc/channel/test_' + i,
    subscriberCount: 1000, growth24h: 1, growth7d: 7, readingRate90d: 1.25,
    description: '测试 *文本* | `引号` ![图](x) &lt; \\ $x$ #1',
  }))
  Object.assign(channels[14], { growth24h: null, growth7d: -10, readingRate90d: null })
  Object.assign(channels[13], { growth24h: 0, growth7d: null, readingRate90d: 0 })
  const rankings = Object.fromEntries(['weekly', 'growth', 'potential', 'readingRate', 'latest']
    .map(key => [key, structuredClone(channels.slice(0, 10))]))
  return { success: true, data: {
    version: 1, updatedAt: '2026-01-02T23:45:06.000Z',
    stats: { channelCount: 30, categoryCount: 2, subscriberCount: 30000 },
    weeklyBasis: 'growth', rankings,
    categories: [
      { slug: 'test', name: '测试 | 分类', url: 'https://nodegram.cc/category/test', channelCount: 30, channels },
      { slug: 'empty', name: '空分类', url: 'https://nodegram.cc/category/empty', channelCount: 0, channels: [] },
    ],
  } }
}

const names = ['README.md', 'README.en.md']
const readBoth = dir => Promise.all(names.map(name => readFile(join(dir, name), 'utf8')))
const mock = payload => async (url, options) => {
  assert.equal(url, 'https://nodegram.cc/api/public/github-directory')
  assert.equal(options.redirect, 'error')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(options.headers.authorization, undefined)
  return Response.json(payload)
}
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'directory-test-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  await cp(new URL('../templates/', import.meta.url), join(dir, 'templates'), { recursive: true })
  assert.deepEqual(await generate({ dir, fetchFn: mock(fixture()) }), names)
  return dir
}

test('renders both languages deterministically, preserving real times, nulls, signs and zero', async t => {
  const dir = await setup(t)
  const before = await readBoth(dir)
  assert.match(before[0], /本周热门 · Top 10/)
  assert.match(before[1], /Trending this week · Top 10/)
  for (const text of before) {
    assert.match(text, /2026-01-03 07:45:06/)
    assert.match(text, /1,000 \| \+1 \| \+7 \| 125.00%/)
    assert.match(text, /1,000 \| — \| -10 \| —/)
    assert.match(text, /1,000 \| 0 \| — \| 0.00%/)
    assert.match(text, /测试 &#124; &#91;链接&#93;/)
    assert.doesNotMatch(text, /<b>|!\[图\]|`引号`|\[链接\]\(x\)|\{\{|undefined|NaN/)
    assert.ok(text.includes('https://nodegram.cc/category/empty)'))
    assert.equal(text.split('\n').filter(x => x.startsWith('|')).length, 77)
    for (const line of text.split('\n').filter(x => x.startsWith('|'))) assert.equal(line.split('|').length, 8)
  }
  assert.deepEqual(await generate({ dir, fetchFn: mock(fixture()) }), [])
  assert.deepEqual(await readBoth(dir), before)
  const newer = fixture()
  newer.data.updatedAt = '2026-01-04T11:00:00.000Z'
  assert.deepEqual(await generate({ dir, fetchFn: mock(newer) }), names)
  for (const text of await readBoth(dir)) assert.match(text, /2026-01-04 19:00:00/)
})

test('allows consistent cross-chart appearances and labels subscription fallback explicitly', async t => {
  const dir = await setup(t)
  const payload = fixture()
  payload.data.weeklyBasis = 'subscribers'
  payload.data.rankings.weekly.length = 5
  assert.equal(validate(payload).unique, 15)
  const input = join(dir, 'preview.json')
  await writeFile(input, JSON.stringify(payload))
  await Promise.all(names.map(name => rm(join(dir, name))))
  await generate({ dir, previewPath: input, fetchFn: () => assert.fail('offline') })
  const [zh, en] = await readBoth(dir)
  assert.match(zh, /本地预览/)
  assert.match(zh, /暂按订阅数排列/)
  assert.match(en, /Sorted by subscriber count/)
  await generate({ dir, fetchFn: mock(fixture()) })
  assert.doesNotMatch((await readBoth(dir))[0], /本地预览/)
})

const invalid = {
  'error response': p => { p.success = false },
  'extra envelope key': p => { p.debug = 1 },
  'unknown version': p => { p.data.version = 2 },
  'extra data key': p => { p.data.extras = 1 },
  'extra stats key': p => { p.data.stats.extras = 1 },
  'extra chart': p => { p.data.rankings.extra = [] },
  'extra category key': p => { p.data.categories[0].id = 1 },
  'extra channel key': p => { p.data.rankings.weekly[0].posts = [] },
  'missing nullable metric': p => { delete p.data.categories[0].channels[14].growth7d },
  'invalid timestamp': p => { p.data.updatedAt = '2026-02-31T00:00:00.000Z' },
  'empty dataset': p => { p.data.categories = [] },
  'empty chart': p => { p.data.rankings.potential = [] },
  'overfull chart': p => { p.data.rankings.latest.push(p.data.categories[0].channels[10]) },
  'overfull category': p => { p.data.categories[0].channels.push(p.data.categories[0].channels[0]) },
  'invalid scale': p => { p.data.stats.channelCount = 29 },
  'inconsistent totals': p => { p.data.stats.subscriberCount = 1 },
  'case-insensitive duplicate': p => {
    const first = p.data.rankings.weekly[0]
    p.data.rankings.weekly[1] = { ...first, username: 'TEST_0', url: 'https://nodegram.cc/channel/TEST_0' }
  },
  'duplicate across categories': p => {
    p.data.categories[0].channelCount--
    p.data.categories[1].channelCount++
    p.data.categories[1].channels = [p.data.rankings.growth[0]]
  },
  'inconsistent duplicate': p => { p.data.rankings.potential[0].subscriberCount++ },
  'lookalike origin': p => { p.data.rankings.weekly[0].url = 'https://nodegram.cc.example.org/channel/test_0' },
  'category traversal': p => { p.data.categories[0].slug = '../test' },
  'URL query': p => { p.data.categories[0].url += '?x=1' },
  'unexpected link': p => { p.data.categories[0].channels[14].description = 'https://example.org' },
  'contact': p => { p.data.categories[0].channels[14].title = 'name＠example' },
  'line break': p => { p.data.categories[0].channels[14].description = 'a\n| injected |' },
  'bidirectional control': p => { p.data.categories[0].channels[14].title = 'x\u202Eabc' },
  'negative readings': p => { p.data.categories[0].channels[14].readingRate90d = -1 },
  'string instead of metric': p => { p.data.categories[0].channels[14].growth7d = '7' },
}
for (const [reason, mutate] of Object.entries(invalid)) {
  test('rejects ' + reason, () => {
    const payload = fixture()
    mutate(payload)
    assert.throws(() => validate(payload))
  })
}

test('network, data and baseline failures leave both files unchanged', async t => {
  const dir = await setup(t)
  const before = await readBoth(dir)
  const failures = [
    async () => { throw Error('network unavailable') },
    async () => Response.json({}, { status: 503 }),
    async () => new Response('<html>'),
    async () => new Response('{', { headers: { 'content-type': 'application/json' } }),
    async () => Response.json('x'.repeat(2 * 1024 * 1024)),
  ]
  for (const mutate of [
    invalid['empty dataset'], invalid['extra channel key'], invalid['empty chart'],
    p => { p.data.updatedAt = '2025-01-01T00:00:00.000Z' },
    p => { p.data.categories[0].channelCount = p.data.stats.channelCount = 20 },
    p => { p.data.rankings.growth.length = 3 },
    p => { p.data.categories[0].channels.length = 10 },
    p => { p.data.stats.subscriberCount = 18000 },
  ]) {
    const payload = fixture()
    mutate(payload)
    failures.push(mock(payload))
  }
  for (const fetchFn of failures) {
    await assert.rejects(generate({ dir, fetchFn }))
    assert.deepEqual(await readBoth(dir), before)
  }
  assert.ok(!(await readdir(dir)).some(file => file.startsWith('.generate-')))
})

test('validates both staged documents before replacing either, rolls back a failed second rename', async t => {
  const dir = await setup(t)
  const before = await readBoth(dir)
  const payload = fixture()
  payload.data.updatedAt = '2026-01-05T00:00:00.000Z'
  const fetchFn = mock(payload)
  let attempts = 0
  await assert.rejects(generate({ dir, fetchFn, replace: async (from, to) => {
    if (++attempts === 2) throw Error('write error')
    await rename(from, to)
  } }), /write error/)
  assert.equal(attempts, 2)
  assert.deepEqual(await readBoth(dir), before)
  await writeFile(join(dir, 'templates/en.md'), '| broken |\n{{rankings}}\n{{categories}}')
  await assert.rejects(generate({ dir, fetchFn }), /Broken Markdown table/)
  assert.deepEqual(await readBoth(dir), before)
  assert.ok(!(await readdir(dir)).some(file => file.startsWith('.generate-')))
})

test('refuses to overwrite files without an intact comparison baseline', async t => {
  const dir = await setup(t)
  await writeFile(join(dir, names[0]), 'Unrecognized content')
  const before = await readBoth(dir)
  await assert.rejects(generate({ dir, fetchFn: mock(fixture()) }), /baseline/)
  assert.deepEqual(await readBoth(dir), before)
})
