import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, isBanned } from '../scripts/discover-sync.mjs';

const gif = (id, userName) => ({ id, userName, type: 1, sexuality: ['gay'], tags: ['Gay', 'Cumshot'], width: 9, height: 16, createDate: 1, urls: { sd: `https://media.redgifs.com/${id}.mp4`, poster: `https://media.redgifs.com/${id}-poster.jpg` } });

test('gesperrte Accounts werden beim Abgleich aussortiert', async () => {
  assert.equal(isBanned({ userName: 'MyDirtyLife' }), true);
  const rg = { search: async (tags, order, page) => ({ gifs: page === 1 ? [gif('a1', 'mydirtylife'), gif('b1', 'someone'), gif('a2', 'MyDirtyLife')] : [] }) };
  const { items } = await collect(rg, 'gay', 'newest');
  assert.deepEqual(items.map((x) => x.id), ['b1']);
});
