// Просмотры за неделю: что смотрели на zhdanovsites.com и всех адресах под ним, что растёт и что с этим делать.
// Просьба Александра 28.12.2026: раз в неделю, коротко, без полотен. Запускает .github/workflows/prosmotry.yml. (Nathan)
//
// Откуда цифры: журнал посещений самого Cloudflare (httpRequestsAdaptiveGroups). На страницы ничего не ставим,
// поэтому видны и игры, где обещано «счётчиков нет». Это не показы в поиске: показ в Google ещё не открытая страница.
// Прошлую неделю берём тем же запросом (Cloudflare хранит 31 день), своей базы нет.
//   CF_STATS          ключ Cloudflare «только чтение аналитики» для zhdanovsites.com (секрет хранилища)
//   TG_TOKEN, TG_CHAT бот отчётов; без них текст только в журнале
import { pathToFileURL } from 'node:url';

const ZONA = 'zhdanovsites.com';
const API = 'https://api.cloudflare.com/client/v4';
const DEN = 86400e3;
const VSEGO = 7;       // строк в списке «Смотрели больше всего»
const MALO = 15;       // меньше просмотров за неделю: слишком мало, чтобы говорить о росте
const ROST = 1.5;      // во сколько раз больше прошлой недели, чтобы назвать ростом
const ROBOT = /bot|crawl|spider|headless|curl|wget|python|unknown|^$/i;

async function cf(key, path, body) {
  const r = await fetch(API + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.errors && j.errors.length)) throw new Error('Cloudflare ' + path + ': ' + r.status + ' ' + JSON.stringify(j.errors || '').slice(0, 300));
  return j;
}

// Открытые страницы (HTML, ответ 200) по адресу и браузеру
const ZAPROS = `query($z:string!,$a:Time!,$b:Time!){viewer{zones(filter:{zoneTag:$z}){
  g:httpRequestsAdaptiveGroups(limit:10000,orderBy:[count_DESC],filter:{datetime_geq:$a,datetime_lt:$b,requestSource:"eyeball",edgeResponseStatus:200,edgeResponseContentTypeName:"html",clientRequestHTTPMethodName:"GET"}){
    count dimensions{clientRequestHTTPHost clientRequestPath userAgentBrowser}}}}}`;

export function adres(host, path) {
  const h = host.toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');
  return h + (path.replace(/\/index\.html$/, '/').replace(/\/+$/, '') || '/');
}

// группы Cloudflare → просмотры по страницам, без роботов и служебных адресов
export function schitat(gruppy) {
  const m = new Map();
  for (const g of gruppy) {
    const d = g.dimensions;
    if (ROBOT.test(d.userAgentBrowser || '') || /^\/(api|cdn-cgi)\//.test(d.clientRequestPath)) continue;
    const a = adres(d.clientRequestHTTPHost, d.clientRequestPath);
    m.set(a, (m.get(a) || 0) + g.count);
  }
  return m;
}

// Растёт: просмотров не меньше MALO и в ROST раз больше, чем неделей раньше. Сначала самый большой прирост.
export function rastut(now, prev) {
  return [...now].map(([a, n]) => ({ a, n, p: prev.get(a) || 0 })).filter((x) => x.n >= MALO && x.n >= x.p * ROST)
    .sort((x, y) => (y.n - y.p) - (x.n - x.p));
}

export function sovet(a) {
  const host = a.split('/')[0], put = a.slice(host.length);
  if (host === 'games.' + ZONA) return put === '/' ? 'портал находят: поставить наверх игры, которые открывают чаще' : 'поднять игру в первый ряд портала и дать на неё ссылку из соседних игр';
  if (host !== ZONA) return 'поднять в начало портала и Нейрополки, проверить «Поделиться» на первом экране';
  if (/^\/(en\/)?$/.test(put)) return 'посмотреть, доходят ли люди до формы';
  if (/^\/(en\/)?(koncept|vs|audit)\//.test(put)) return 'поставить рядом ссылку на услугу и поднять в работах';
  return 'дополнить страницу и дать на неё ссылки из похожих статей';
}

const slovo = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'просмотр' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'просмотра' : 'просмотров');
const chislo = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const summa = (m) => [...m.values()].reduce((a, b) => a + b, 0);

export function tekst(now, prev, imya, s, po) {
  const vsego = summa(now), bylo = summa(prev), L = [];
  L.push('👀 Просмотры за неделю, ' + s + '–' + po, '');
  L.push('Всего ' + chislo(vsego) + ' ' + slovo(vsego) + (bylo ? ', неделей раньше ' + chislo(bylo) : '') + '.');
  L.push('', 'Смотрели больше всего:');
  [...now].sort((x, y) => y[1] - x[1]).slice(0, VSEGO).forEach(([a, n], i) => L.push((i + 1) + '. ' + imya(a) + ': ' + chislo(n) + (prev.get(a) ? ' (было ' + chislo(prev.get(a)) + ')' : '')));
  const r = rastut(now, prev).slice(0, 3);
  if (r.length) {
    L.push('', 'Растёт, и что с этим сделать:');
    r.forEach((x) => L.push('• ' + imya(x.a) + ', ' + chislo(x.p) + ' → ' + chislo(x.n) + ': ' + sovet(x.a) + '.'));
  }
  L.push('', 'Это открытые страницы, а не показы в поиске. Известных роботов убрал, но часть могла остаться.');
  return L.join('\n');
}

// Название страницы берём с неё самой: список игр растёт каждый день, вести второй не нужно
async function zagolovok(a) {
  try {
    const r = await fetch('https://' + a, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'ZhdanovStats bot' } });
    if (!r.ok) return '';
    const t = ((await r.text()).match(/<title[^>]*>([^<]+)/i) || [])[1] || '';
    return t.replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').split(/\s[|·—–-]\s|:\s/)[0].trim().slice(0, 60);
  } catch (e) { return ''; }
}

async function main() {
  const { CF_STATS, TG_TOKEN, TG_CHAT } = process.env;
  if (!CF_STATS) { console.log('Ключа CF_STATS ещё нет: отчёт не отправляю.'); return; }
  const zona = (await cf(CF_STATS, '/zones?name=' + ZONA)).result[0];
  if (!zona) throw new Error('ключ не видит ' + ZONA);
  const konec = Math.floor(Date.now() / DEN) * DEN;   // сегодняшний неполный день не берём
  const nedelya = async (a, b) => schitat((await cf(CF_STATS, '/graphql', { query: ZAPROS,
    variables: { z: zona.id, a: new Date(a).toISOString(), b: new Date(b).toISOString() } })).data.viewer.zones[0].g);
  const prev = await nedelya(konec - 14 * DEN, konec - 7 * DEN), now = await nedelya(konec - 7 * DEN, konec);
  if (!now.size) throw new Error('Cloudflare вернул пустую неделю, отчёт не отправляю');
  const nuzhny = new Set([...[...now].sort((x, y) => y[1] - x[1]).slice(0, VSEGO).map((x) => x[0]), ...rastut(now, prev).slice(0, 3).map((x) => x.a)]);
  const imena = new Map(await Promise.all([...nuzhny].map(async (a) => [a, await zagolovok(a)])));
  const d = (t) => new Date(t).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  const text = tekst(now, prev, (a) => (imena.get(a) ? imena.get(a) + ' (' + a.replace(/\/$/, '') + ')' : a.replace(/\/$/, '')), d(konec - 7 * DEN), d(konec - DEN));
  console.log(text);
  // для разбора в проекте: первые 40 страниц в журнал запуска, Александру они не уходят
  console.log('\nПОДРОБНО\n' + [...now].sort((x, y) => y[1] - x[1]).slice(0, 40).map(([a, n]) => n + '\t' + (prev.get(a) || 0) + '\t' + a).join('\n'));
  if (!TG_TOKEN || !TG_CHAT) return;
  const r = await fetch('https://api.telegram.org/bot' + TG_TOKEN + '/sendMessage', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: TG_CHAT, text, disable_web_page_preview: true }) }).then((x) => x.json());
  if (!r.ok) throw new Error('Telegram: ' + r.description);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
