import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';

const frontend = await readFile(new URL('../experiments/sozluk-okuru/app.js', import.meta.url), 'utf8');

function client(search) {
  const app = { innerHTML: '' };
  const context = vm.createContext({
    URL, URLSearchParams, Intl, console,
    location: { search },
    localStorage: { getItem: () => null },
    document: { querySelector: s => s === '#app' ? app : null, documentElement: { dataset: {} } },
  });
  // Suppress only startup: tests invoke the real render path explicitly.
  vm.runInContext(frontend.replace(/render\(\);\s*$/, ''), context);
  return { context, app };
}

// The worker's own pagination tests live in the private mgl-services repo.
test('frontend page parser preserves high pages and existing input normalization', () => {
  for (const [value, expected] of [[null,1], ['',1], ['bad',1], ['Infinity',1], ['-2',1], ['0',1], ['1',1], ['249',249], ['250',250], ['251',251], ['305',305], ['5000',5000], ['305.9',305]]) {
    const { context } = client(value === null ? '' : '?page=' + encodeURIComponent(value));
    assert.equal(vm.runInContext('pageValue()', context), expected);
  }
});

test('topic rendering requests the right page and pagers cross 250', async () => {
  // A deterministic 400-page topic fixture, shaped like the bridge's { ok, data } reply.
  for (const page of [1, 249, 250, 251, 305, 306, 400]) {
    const { context, app } = client(`?topic=998540&page=${page}`);
    context.fetch = async url => {
      const u = new URL(url);
      assert.equal(u.pathname, '/v1/topic');
      assert.equal(u.searchParams.get('id'), '998540');
      assert.equal(Number(u.searchParams.get('page')), page);
      return Response.json({ ok: true, data: { Id:998540, Title:'pagination fixture', PageIndex:page, PageCount:400, Entries:[{Id:page, Content:`entry on page ${page}`}], EntryCounts:{Total:4000} } });
    };
    await vm.runInContext('render()', context);
    assert.match(app.innerHTML, new RegExp(`value="${page}"`));
    assert.match(app.innerHTML, new RegExp(`entry on page ${page}`));
    assert.match(app.innerHTML, /max="400"/);
    if (page < 400) assert.ok(app.innerHTML.includes(`?topic=998540&page=${page+1}`));
    if (page > 1) assert.ok(app.innerHTML.includes(`?topic=998540&page=${page-1}`));
  }
});

test('current-day jump still finds entries beyond page 250', async () => {
  const { context } = client('?topic=998540');
  const requests = [];
  const today = new Date().toISOString();
  const data = page => ({ PageIndex:page, PageCount:400, Entries:[{Id:page, Created:page >= 305 ? today : '2000-01-01T12:00:00Z'}] });
  context.fetch = async url => {
    const page = Number(new URL(url).searchParams.get('page'));
    requests.push(page);
    return Response.json({ok:true,data:data(page)});
  };
  context.first = data(1);
  const located = await vm.runInContext('locateCurrentDay(998540, first)', context);
  assert.equal(located.data.PageIndex, 305);
  assert.equal(located.entryId, 305);
  assert.ok(requests.some(p => p > 250));
});

test('author entries page lists entries with their topics and pages past 250', async () => {
  for (const page of [1, 251, 307]) {
    const { context, app } = client(`?author=${encodeURIComponent('kuzey yildizi')}&page=${page}`);
    context.fetch = async url => {
      const u = new URL(url);
      assert.equal(u.pathname, '/v1/user-entries');
      assert.equal(u.searchParams.get('nick'), 'kuzey yildizi');
      assert.equal(Number(u.searchParams.get('page')), page);
      return Response.json({ ok: true, data: { PageIndex: page, PageCount: 307, Entries: [
        { TopicId: { Id: 6371703, Title: 'uyku kalitesini artıran şeyler' }, Entry: { Id: 102265904, Content: `entry on page ${page}`, Author: { Nick: 'kuzey yildizi' }, Created: '2020-02-18T10:54:38', IsPinnedOnProfile: page === 1 } }
      ] } });
    };
    await vm.runInContext('render()', context);
    assert.match(app.innerHTML, /href="\?topic=6371703">uyku kalitesini artıran şeyler<\/a>/);
    assert.match(app.innerHTML, new RegExp(`entry on page ${page}`));
    assert.match(app.innerHTML, /https:\/\/eksisozluk\.com\/entry\/102265904/);
    assert.equal(app.innerHTML.includes('sabitlenmiş'), page === 1);
    if (page < 307) assert.ok(app.innerHTML.includes(`author=kuzey+yildizi&page=${page+1}`) || app.innerHTML.includes(`author=kuzey%20yildizi&page=${page+1}`));
  }
});

test('topic entries stay free of topic context lines', async () => {
  const { context, app } = client('?topic=998540&page=2');
  context.fetch = async () => Response.json({ ok: true, data: { Id: 998540, Title: 't', PageIndex: 2, PageCount: 3, Entries: [{ Id: 1, Content: 'x', Author: { Nick: 'a' } }], EntryCounts: { Total: 30 } } });
  await vm.runInContext('render()', context);
  assert.ok(!app.innerHTML.includes('entryContext'));
});
