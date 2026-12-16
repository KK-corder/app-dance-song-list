// ?demo=1 の作り物のデータと作り物の検索。曲名・動画は全部架空（外の通信をしない）

function fakeId(n) {
  return `demo${String(n).padStart(7, '0')}`; // 11 文字（YouTube の id と同じ長さ）
}

function v(n, title, channel) {
  return { id: fakeId(n), title, channel };
}

export function demoSongs(now = new Date().toISOString()) {
  const rows = [
    ['want', 'Paper Lantern Parade', 'Moonlit Ferry', ['house'], 'chorus1', '', 1],
    ['want', 'Velvet Signal', 'The Quiet Arcade', ['girls'], '', 'テンポ速め。0.75 から', 2],
    ['want', 'Cloudberry Drive', 'Saki Hoshino', [], '1A・1B・chorus1', '', null],
    ['next', 'Midnight Runner', 'Neon Harbor', ['boys', '4th', 'emozemi'], 'intro・1A・1B・chorus1・outro', '', 3],
    ['next', 'Blue Hour', 'Glass Orchard', [], '', '動画をまだ選んでいない', null],
    ['next', 'Lemon Soda Skies', 'Kaito Ame', ['girls', '5th', 'hiphop'], 'intro・1A', '', 4],
    ['next', 'Gravity Waltz', 'Orbit Lane', ['boys', 'house'], 'dance break・last chorus', '腕の角度を鏡で見る', 5],
    ['next', 'Paper Planes Again', 'Hana & the Tides', ['girls', 'mob'], 'chorus2', '', 6],
    ['next', 'Static Bloom', 'Rina Kuze', [], 'bridge・last chorus', '撮り直すかも', 7],
    ['next', 'Sunday Satellite', 'Low Tide Club', ['kofu-fes'], 'chorus1', '', 8],
    ['posted', 'Copper Moon', 'Velvet Ferris', ['girls'], '2A・2B', '', 9],
    ['posted', 'Afterglow Stairs', 'Mio Saeki', ['floor'], 'last chorus', '', 10],
  ];
  const order = {};
  return rows.map(([stage, title, artist, tags, parts, note, vid], i) => {
    order[stage] = (order[stage] || 0);
    const video = vid ? v(vid, `${title} – Dance Practice（作り物）`, `Demo Choreo ${vid}`) : null;
    const candidates = vid ? [video, v(vid + 100, `${title} 振り付け 反転（作り物）`, 'Mirror Studio（作り物）'), v(vid + 200, `${title} tutorial（作り物）`, 'Slow Steps（作り物）')] : [];
    return {
      id: `demo-${i + 1}`,
      title,
      artist,
      year: [2015, 2018, null, 2020, null, 2024][i % 6],
      stage,
      tags,
      parts,
      note,
      video,
      candidates,
      rate: title === 'Midnight Runner' ? 0.75 : 1,
      mirror: title === 'Gravity Waltz',
      loop: title === 'Midnight Runner' ? { start: 56, end: 101, on: true } : null,
      postUrl: stage === 'posted' ? `https://example.com/demo-post-${i + 1}` : '',
      myVideo: null,
      marks: title === 'Midnight Runner' ? { intro: 5, '1A': 20, '1B': 38, chorus1: 56, outro: 130 } : {},
      practicedAt: '',
      order: order[stage]++,
      createdAt: now,
      updatedAt: now,
    };
  });
}

let counter = 500;

// 作り物の検索: 3 本の候補を少し待ってから返す
export async function fakeSearch(song, { delayMs = 400 } = {}) {
  await new Promise((r) => setTimeout(r, delayMs));
  const base = counter;
  counter += 3;
  const t = song.title;
  return {
    ok: true,
    videos: [
      v(base, `${t} – Dance Practice（作り物）`, 'Demo Choreo（作り物）'),
      v(base + 1, `${t} 振り付け 反転（作り物）`, 'Mirror Studio（作り物）'),
      v(base + 2, `${t} tutorial（作り物）`, 'Slow Steps（作り物）'),
    ],
  };
}

// 作り物の動画の長さ（id から決める）
export function demoDuration(videoId) {
  let h = 0;
  for (const c of String(videoId)) h = (h * 31 + c.charCodeAt(0)) % 997;
  return 150 + (h % 90);
}
