// GoonHub › Entdecken: täglich frische Listen von RedGIFs holen und in Firestore ablegen.
// Der Push-Dienst bei Cloudflare wird von RedGIFs gedrosselt (429), deshalb läuft das hier als GitHub Action
// (.github/workflows/discover.yml). Gespeichert werden nur Links, Maße und Tags, keine Videos.
// discover/{cat}_{topic}: { items: [{ id, w, h, dur, audio, sd, poster, tags, user, at }], order, at }
// Im öffentlichen Protokoll stehen nur Anzahlen, keine Links.
//
// Benötigtes Secret: FIREBASE_SERVICE_ACCOUNT

import admin from 'firebase-admin';

const RG = 'https://api.redgifs.com/v2';
const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json' };
export const TOPICS = {
  popular: '', newest: '', cumshot: 'Cumshot', blowjob: 'Blowjob', jerkoff: 'Jerk Off', anal: 'Anal', solo: 'Solo Male', muscle: 'Muscle', suit: 'Suit|Office|Business',
  hairychest: 'Hairy Chest', hairy: 'Hairy', shredded: 'Ripped|Abs|Fitness', bigdick: 'Big Dick', sixpack: 'Abs',
  gangbang: 'Gangbang|Gang Bang', bukkake: 'Bukkake', facecum: 'Facial|Cum On Face', cum: 'Cum', mencum: 'Cumming|Male Orgasm',
  german: 'German', germanmuscle: 'German,Muscles|German,Muscle|German,Abs|German',
  incar: 'Car|Car Sex|Backseat', carsolo: 'Car,Solo Male|Car,Solo|Car,Jerk Off|Car,Masturbation|Car',driving: 'Driving|Jerking While Driving',
  uniform: 'Uniform|Military|Police', police: 'Police|Cop|Policeman', fireman: 'Gay,Firefighter|Gay,Fireman|Firefighter|Fireman',
  americanmuscle: 'American,Muscles|American,Muscle|American,Abs|American', americancum: 'American,Cum|American,Cumshot|American',
  canadianmuscle: 'Canadian,Muscles|Canadian,Muscle|Canadian,Abs|Canadian', canadiancum: 'Canadian,Cum|Canadian,Cumshot|Canadian',
  heteromensolo: 'Straight Guy|Str8|Straight Male|Straight Men|Straight,Solo Male|Straight,Jerk Off|Solo Male',
  heterocarsolo: 'Straight Guy,Car|Str8,Car|Straight,Car|Solo Male,Car|Car,Jerk Off|Car',
  sauna: 'Sauna|Steam Room', gym: 'Gym|Locker Room', outdoor: 'Outdoor|Outside|Nature', mutualjerk: 'Mutual Masturbation|Circle Jerk|Jerking Together',
};
// Themen nur für bestimmte Kategorien (Rest für alle)
// Seltene Themen: ohne Kategorie-Tag suchen (der Kategorie-Filter sortiert trotzdem streng aus) und nur Treffer mit passenden Tags behalten
export const RAW = { germanmuscle: true, americanmuscle: true, americancum: true, canadianmuscle: true, canadiancum: true, fireman: true, carsolo: true, heteromensolo: true, heterocarsolo: true };
const MUSCLE_RE = /muscle|muscular|bodybuild|hunk|ripped|abs|six ?pack|beefy|jacked|buff|gym|fitness/i;
const has = (g, re) => (g.tags || []).some((t) => re.test(t));
export const MATCH = {
  germanmuscle: (g) => has(g, MUSCLE_RE) && has(g, /german/i),
  americanmuscle: (g) => has(g, MUSCLE_RE) && has(g, /american|usa/i),
  americancum: (g) => has(g, /cum|jizz|load|orgasm/i) && has(g, /american|usa/i),
  carsolo: (g) => has(g, /\bcar\b|in car|backseat|vehicle/i) && has(g, /solo|jerk|masturbat|stroking|wank/i) && !has(g, /couple|threesome|group|blowjob|fuck/i),
  canadianmuscle: (g) => has(g, MUSCLE_RE) && has(g, /canad/i),
  canadiancum: (g) => has(g, /cum|jizz|load|orgasm/i) && has(g, /canad/i),
};
export const ONLY = { muscle: ['gay'], suit: ['gay'], shredded: ['gay'], bigdick: ['gay'], sixpack: ['gay'], mencum: ['gay'], germanmuscle: ['gay'], sauna: ['gay'], gym: ['gay'], outdoor: ['gay'], mutualjerk: ['gay'], americanmuscle: ['gay'], canadianmuscle: ['gay'], police: ['gay'], fireman: ['gay'], heteromensolo: ['hetero'], heterocarsolo: ['hetero'], hairychest: ['gay', 'bi'], hairy: ['gay', 'bi'] };
/** KI-erstellte GIFs erkennen (Tags, Nischen oder Beschreibung), die werden nie gezeigt */
export const AI_RE = /(^|[^a-z])(ai|a\.i\.)([^a-z]|$)|ai[ -]?generated|artificial intelligence|stable ?diffusion|midjourney|deepfake|\bgenerated\b|ai ?(art|porn|girls?|boys?|guys?|men|model|hunks?|muscle|gay|nsfw|video|animation|creat\w*)|(^|[^a-z])(aiart|aiporn|aigenerated|aigen|aigay|nsfwai|unstable ?diffusion|sdxl|comfyui|dall-?e|novelai|faceswap|face ?swap|synthetic|hentai|anime|cartoons?|animated|animation|3d|cgi|rendered|render|sfm|blender|rule ?34|koikatsu|daz ?3d|virt-?a-?mate|vam|honey ?select|digital ?art|fake)([^a-z]|$)|\bkünstliche intelligenz\b/i;
// Ausgeblendet, wenn es ausdrücklich in den Hashtags steht: Transgender, Furry, Femboy, Asia
export const BLOCK_RE = /(^|[^a-z])(trans|transgender|transsexual|trans ?(wom[ae]n|m[ae]n|girls?|guys?)|tgirls?|ts|shemales?|ladyboys?|tranny|ftm|mtf|furry|furries|yiff|femboys?|fembois?|girl ?dick|girl ?cock|futa|futanari|asians?|asia|japan|japanese|jav|chinese|china|korean?s?|thai|thailand|filipin[ao]s?|pinay|pinoy|vietnam(ese)?|indonesian?|malaysian?|cambodian|taiwan(ese)?|hong ?kong)([^a-z]|$)/i;
// Für immer gesperrte Accounts (klein geschrieben), muss zu BANNED_USERS in js/discover.js passen
export const BANNED_USERS = new Set(['mydirtylife']);
export const isBanned = (g) => BANNED_USERS.has(String(g?.userName || '').toLowerCase());
export const isBlocked = (g) => [...(g?.tags || []), ...(g?.niches || [])].some((t) => BLOCK_RE.test(String(t)));
// Bei Gay: nichts mit Frauen oder Hetero-Bezug (auch wenn RedGIFs es als gay einordnet)
export const FEMALE_RE = /(^|[^a-z])(pussy|tits|titties|boobs?|girls?|girlfriends?|wom[ae]n|milfs?|wife|wives|hotwife|lesbians?|straight|str8|hetero|females?|ffm|mmf|latinas?|babes?|stepmom|stepsis(ter)?|schoolgirls?|cougars?|bbw|futa|futanari|busty|curvy|petite|pawg|thicc|cowgirl|squirt(s|ing)?|booty|blondes?|brunettes?|redheads?|her|she|gf|wifey|camgirls?|e-?girls?|goddess|mistress|dominatrix|femdom|pegging|strap ?on|tribbing|scissoring|cuckqueen|hotwifing|vixen|bimbo|nympho|slutwife|creampie ?pussy)([^a-z]|$)/i;
const maleOnly = (t) => String(t).replace(/boy[ -]?pussy|man[ -]?tits|moobs/gi, '');
export const hasFemale = (g) => [...(g?.tags || []), ...(g?.niches || []), g?.description || ''].some((t) => FEMALE_RE.test(maleOnly(t)))
  || /female/i.test(String(g?.contentType || ''));
// Hetero-Männer solo: keine Frau zu sehen, ausdrücklich hetero (Sexualität oder Hashtag), nur ein Mann
const noWoman = (g) => ![...(g?.tags || []), ...(g?.niches || []), g?.description || ''].some((t) => FEMALE_RE.test(maleOnly(t).replace(/straight|str8|hetero/gi, '')));
const straightMan = (s, g) => !s.includes('lesbian') && noWoman(g) && (s.includes('straight') || has(g, /straight|str8|hetero/i))
  && has(g, /solo|jerk|masturbat|stroking|wank|cock|dick|cum/i) && !has(g, /couple|threesome|group|blow ?job|fuck|gay|twink|bear|daddy/i);
export const KEEP = {
  heteromensolo: straightMan,
  heterocarsolo: (s, g) => straightMan(s, g) && has(g, /\bcar\b|in car|backseat|vehicle/i),
};
export const isAi = (g) => [...(g?.tags || []), ...(g?.niches || []), g?.description || '', g?.contentType || ''].some((t) => AI_RE.test(String(t)));

export const CATS = {
  gay: { tag: 'Gay', popular: 'Gay', keep: (s, g) => s.length === 1 && s[0] === 'gay' && !hasFemale(g) },
  bi: { tag: 'Bisexual', popular: 'Bisexual', keep: (s) => s.includes('bisexual') },
  hetero: { tag: '', popular: 'Straight', keep: (s) => s.includes('straight') && !s.includes('gay') },
};
const MAX_ITEMS = 200;
const MIN_FRESH = 80; // weniger als das aus den letzten 7 Tagen → mit den besten der letzten 28 Tage auffüllen
const okUrl = (u) => (typeof u === 'string' && /^https:\/\/media\.redgifs\.com\//.test(u) ? u : null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** RedGIFs-Zugang mit Neuversuchen (401 = neuer Schlüssel, 429 = warten) */
export function client(fetchImpl = fetch, { pause = 1200 } = {}) {
  let token = null;
  const stats = { calls: 0, retries: 0 };
  return {
    stats,
    async search(tags, order, page) {
      for (let i = 0; i < 4; i++) {
        if (!token) {
          const t = await fetchImpl(`${RG}/auth/temporary`, { headers: UA });
          token = (await t.json().catch(() => ({}))).token || null;
          if (!token) { stats.retries++; await sleep(pause * 4); continue; }
        }
        await sleep(pause);
        stats.calls++;
        const r = await fetchImpl(`${RG}/gifs/search?tags=${encodeURIComponent(tags)}&order=${order}&count=80&page=${page}`, { headers: { ...UA, Authorization: `Bearer ${token}` } });
        if (r.status === 401) { token = null; stats.retries++; continue; }
        // gebremst: kurz warten und mit neuem Schlüssel weiter (lange Wartezeiten haben den Abgleich früher sprengen lassen)
        if (r.status === 429) { stats.retries++; token = null; await sleep(pause * 8); continue; }
        if (!r.ok) return null;
        return await r.json();
      }
      return null;
    },
  };
}

/** Liste für eine Kategorie und ein Thema */
export async function collect(rg, cat, topic) {
  const c = CATS[cat];
  const variants = topic === 'popular' || topic === 'newest' ? [c.popular] : TOPICS[topic].split('|').map((t) => [RAW[topic] ? '' : c.tag, t].filter(Boolean).join(','));
  const match = MATCH[topic] || (() => true);
  const keep = KEEP[topic] || c.keep;
  // Wer KI-Inhalte postet (oder bei Gay Frauen und Hetero), fliegt mit allen seinen GIFs raus
  const badUsers = new Set();
  const run = async (order, pages) => {
    const seen = new Set(), items = [];
    for (let page = 1; page <= pages && items.length < MAX_ITEMS; page++) {
      let any = false;
      for (const tags of variants) {
        const b = await rg.search(tags, order, page);
        for (const g of b?.gifs || []) {
          any = true;
          const sx = g.sexuality || [];
          if (g.userName && (isAi(g) || (cat === 'gay' && (hasFemale(g) || sx.includes('straight') || sx.includes('lesbian'))))) badUsers.add(String(g.userName));
          if (isBanned(g) || g.type !== 1 || seen.has(g.id) || !keep(g.sexuality || [], g) || !okUrl(g.urls?.sd) || isAi(g) || isBlocked(g) || !match(g)) continue;
          seen.add(g.id);
          items.push({
            id: String(g.id), w: g.width || 9, h: g.height || 16, dur: g.duration || 0, audio: !!g.hasAudio,
            sd: okUrl(g.urls.sd), poster: okUrl(g.urls.poster) || okUrl(g.urls.thumbnail), tags: (g.tags || []).filter((t) => !/^r\//.test(t)).slice(0, 5).map(String),
            user: String(g.userName || ''), at: Number(g.createDate) || 0,
          });
        }
      }
      if (!any) break;
    }
    return items.slice(0, MAX_ITEMS);
  };
  // Reiter „Neu“: einfach die neuesten Videos der Kategorie
  if (topic === 'newest') return { items: await run('latest', 3), order: 'latest' };
  let order = 'top7';
  let items = await run(order, 3);
  if (items.length < MIN_FRESH) {
    // die frischen zuerst, dann mit älteren (bis 28 Tage) auffüllen
    const have = new Set(items.map((x) => x.id));
    const wider = (await run('top28', 3)).filter((x) => !have.has(x.id));
    if (wider.length) { items = [...items, ...wider].slice(0, MAX_ITEMS); order = items.length && have.size ? 'top7+28' : 'top28'; }
  }
  // seltene Themen (z. B. Gay Bukkake) tauchen in den Bestenlisten gar nicht auf → mit den neuesten auffüllen
  if (items.length < MIN_FRESH) {
    const have = new Set(items.map((x) => x.id));
    const newest = (await run('latest', 3)).filter((x) => !have.has(x.id));
    if (newest.length) { items = [...items, ...newest].slice(0, MAX_ITEMS); order = have.size ? `${order}+neu` : 'latest'; }
  }
  items = items.filter((x) => !x.user || !badUsers.has(x.user));
  return { items, order };
}

// Direkt aufgerufen (nicht beim Import in Tests)
if (import.meta.url === `file://${process.argv[1]}`) {
  const { FIREBASE_SERVICE_ACCOUNT } = process.env;
  if (!FIREBASE_SERVICE_ACCOUNT) { console.log('Secret FIREBASE_SERVICE_ACCOUNT fehlt, nichts zu tun.'); process.exit(0); }
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
  const db = admin.firestore();
  const rg = client();
  let failed = 0;
  // DISCOVER_CATS=gay,bi → nur diese Kategorien (die Action holt jede Kategorie gleichzeitig auf einem eigenen Rechner)
  const only = (process.env.DISCOVER_CATS || '').split(',').map((x) => x.trim()).filter((x) => CATS[x]);
  // DISCOVER_TOPICS=cum,mencum → nur diese Themen (Gay hat die meisten Themen und wird auf zwei Rechner verteilt)
  const topics = (process.env.DISCOVER_TOPICS || '').split(',').map((x) => x.trim()).filter((x) => x in TOPICS);
  for (const cat of only.length ? only : Object.keys(CATS)) {
    for (const topic of topics.length ? topics : Object.keys(TOPICS)) {
      if (ONLY[topic] && !ONLY[topic].includes(cat)) continue;
      const { items, order } = await collect(rg, cat, topic);
      if (!items.length) { failed++; console.log(`${cat}/${topic}: keine Treffer (alte Liste bleibt)`); continue; }
      await db.doc(`discover/${cat}_${topic}`).set({ items, order, at: Date.now() });
      console.log(`${cat}/${topic}: ${items.length} GIFs (${order})`);
    }
  }
  console.log(`Fertig. Anfragen ${rg.stats.calls}, Neuversuche ${rg.stats.retries}, leer ${failed}`);
  process.exit(0);
}
