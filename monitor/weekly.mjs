// Проверка наших сайтов раз в неделю. В Telegram уходит только настоящая поломка, не больше трёх сайтов.
// Всё работает: сообщения нет совсем (решение Александра 28.12.2026: без полотна, без зелёного «в порядке»).
// Не пишем и не считаем: Cloudflare и Россию, noindex у концептов, отзывы, цены, почтовые записи домена, оценки.
// Список берётся с живого zhdanovsites.com: убрали сайт с нашего сайта, он сам пропал и отсюда.
// Запускает .github/workflows/weekly.yml. Проба без Telegram: node monitor/weekly.mjs --proba [адрес ...]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const HOME = 'https://zhdanovsites.com';
const SHOW = 3;          // сайтов в одном сообщении
const LINKS = 40;        // внутренних ссылок с одной страницы
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const args = process.argv.slice(2), PROBA = args.includes('--proba');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Чем больше вес, тем выше сайт в сообщении
const WEIGHT = { down: 100, noindex: 50, script: 10, link: 8, image: 6, file: 5, wide: 4 };

async function load(url, method = 'GET') {
  const r = await fetch(url, { method, headers: { 'user-agent': UA }, signal: AbortSignal.timeout(25000) });
  return { status: r.status, url: r.url, text: method === 'GET' ? await r.text() : '' };
}

async function ourSites() {
  const own = [HOME + '/?lang=ru', HOME + '/en/', 'https://games.zhdanovsites.com/'];
  const pages = await Promise.all(['/?lang=ru', '/work-rest?lang=ru', '/en/', '/en/work-rest', '/vs/data/_list.json'].map(async (p) => {
    const r = await load(HOME + p);
    if (r.status !== 200) throw new Error('список сайтов: ' + p + ' ответ ' + r.status);
    return r.text;
  }));
  const found = pages.join('\n').match(/https:\/\/(?:[a-z0-9-]+\.(?:pages\.dev|zhdanovsites\.com)|zhdanovsites\.com\/koncept\/[a-z0-9-]+)(?=[/"'?#])/g) || [];
  return [...new Set([...own, ...found.map((u) => u + '/')])];
}

async function look(browser, url) {
  const problems = new Map();
  const add = (kind, text) => problems.set(kind + '|' + text, { kind, text });
  const origin = new URL(url).origin;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  let name = url.replace(/^https:\/\//, '').replace(/\/$/, '');
  // ошибки чужих виджетов и счётчиков не наши: берём только те, где в пути ошибки наш адрес
  page.on('pageerror', (e) => { if (String(e.stack).includes(origin)) add('script', 'ошибка в коде страницы: ' + String(e.message).split('\n')[0].slice(0, 120)); });
  page.on('response', (r) => {
    if (r.status() < 400 || !r.url().startsWith(origin) || r.request().isNavigationRequest()) return;
    if (r.request().resourceType() !== 'image') add('file', 'не загрузился файл ' + new URL(r.url()).pathname + ' (' + r.status() + ')');
  });
  try {
    const r = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    if (!r || r.status() >= 400) { add('down', 'сайт не открывается, ответ ' + (r ? r.status() : 'пустой')); return { name, problems }; }
    await page.evaluate(async () => {
      for (let y = 0; y < Math.min(document.body.scrollHeight, 30000); y += 700) { scrollTo(0, y); await new Promise((f) => setTimeout(f, 60)); }
      scrollTo(0, 0);
    });
    await page.waitForTimeout(1000);
    // чужие значки счётчиков (LiveInternet, Mail, Яндекс) не считаем: их режут блокировщики
    const d = await page.evaluate(() => ({
      title: document.title.trim(),
      empty: document.body.innerText.trim().length < 40,
      noindex: /noindex/i.test(document.querySelector('meta[name=robots]')?.content || ''),
      wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      images: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.getAttribute('src') && i.getBoundingClientRect().width > 0 && !/yadro\.ru|top[^/]*mail\.ru|mc\.yandex/.test(i.src)).map((i) => i.currentSrc || i.src),
      links: [...document.querySelectorAll('a[href]')].map((a) => a.href.split('#')[0]),
    }));
    if (d.title) name = d.title.split(/ [|·—–] /)[0].slice(0, 60);
    if (d.empty) add('down', 'страница открывается пустой');
    if (d.noindex && [HOME, 'https://games.zhdanovsites.com'].includes(origin) && !url.includes('/koncept/')) add('noindex', 'страница закрыта от поиска, а должна находиться');
    if (d.wide > 1) add('wide', 'на телефоне страница ездит вбок на ' + d.wide + ' px');
    d.images.forEach((i) => add('image', 'не показывается картинка ' + decodeURI(new URL(i).pathname)));
    const links = [...new Set(d.links)].filter((h) => h.startsWith(origin + '/') && !h.includes('/cdn-cgi/')).slice(0, LINKS);
    while (links.length) {
      await Promise.all(links.splice(0, 8).map(async (h) => {
        let s = await load(h, 'HEAD').then((x) => x.status, () => 0);
        // часть серверов на короткий запрос HEAD врёт 404: переспрашиваем обычным
        if (s >= 400) s = await load(h).then((x) => x.status, () => 0);
        if (s === 404 || s === 410 || s >= 500) add('link', 'ссылка ведёт в никуда: ' + decodeURI(new URL(h).pathname) + ' (' + s + ')');
      }));
    }
  } catch (e) {
    add('down', 'сайт не открывается: ' + String(e.message).split('\n')[0].slice(0, 90));
  } finally { await ctx.close(); }
  return { name, problems };
}

const given = args.filter((a) => a.startsWith('http'));
const sites = given.length ? given : await ourSites();
const browser = await chromium.launch();
const bad = [], queue = [...sites];
await Promise.all([1, 2, 3, 4].map(async () => {
  while (queue.length) {
    const url = queue.shift();
    const first = await look(browser, url);
    let list = [];
    if (first.problems.size) {
      // Случайный сбой сети не поломка: пишем только то, что повторилось через полминуты
      await wait(30000);
      const again = await look(browser, url);
      const kinds = new Set([...again.problems.values()].filter((p) => p.kind === 'down').map((p) => p.kind));
      list = [...first.problems].filter(([key, p]) => again.problems.has(key) || kinds.has(p.kind)).map(([, p]) => p);
    }
    list.sort((a, b) => WEIGHT[b.kind] - WEIGHT[a.kind]);
    console.log(list.length ? 'ПОЛОМКА ' : 'работает', url, list.map((p) => p.text).join('; '));
    if (list.length) bad.push({ url, name: first.name, list, weight: WEIGHT[list[0].kind] });
  }
}));
await browser.close();
console.log('Проверено сайтов: ' + sites.length + ', с поломками: ' + bad.length);

if (bad.length) {
  bad.sort((a, b) => b.weight - a.weight || b.list.length - a.list.length);
  const out = ['Что сломалось на наших сайтах'];
  for (const s of bad.slice(0, SHOW)) {
    out.push('', s.name, s.url);
    s.list.slice(0, 2).forEach((p) => out.push('• ' + p.text));
    if (s.list.length > 2) out.push('• и ещё мелочей: ' + (s.list.length - 2));
  }
  if (bad.length > SHOW) out.push('', 'Поломки есть ещё на других сайтах: ' + (bad.length - SHOW) + '.');
  const text = out.join('\n');
  console.log('\n' + text);
  const { TG_TOKEN, TG_CHAT } = process.env;
  if (!PROBA && TG_TOKEN && TG_CHAT) {
    const r = await fetch('https://api.telegram.org/bot' + TG_TOKEN + '/sendMessage', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT, text: text.slice(0, 4000), disable_web_page_preview: true }),
    }).then((x) => x.json());
    if (!r.ok) { console.error('Telegram:', r.description); process.exitCode = 1; }
  }
}
