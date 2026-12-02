import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'

const [hostFile, lodashFile, componentFile] = process.argv.slice(2)
if (process.argv.length !== 5 || !process.env.CHROME_PATH) {
  throw new Error('Set CHROME_PATH and run: node browser-smoke.mjs <host.user.js> <lodash.min.js> <component.js>')
}
function checkedText(file, hash) {
  const bytes = fs.readFileSync(file)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, 'Checksum mismatch: ' + file)
  return bytes.toString('utf8')
}
const host = checkedText(hostFile, '4fab083874ac845fa0a488cb180a5df9314e1dcc509fa857a81dd47746e096c5')
const lodash = checkedText(lodashFile, 'a9705dfc47c0763380d851ab1801be6f76019f6b67e40e9b873f8b4a0603f7a9')
const artifact = fs.realpathSync(componentFile)
const origin = 'https://live.bilibili.com'
const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: ['--disable-background-networking', '--disable-component-update', '--no-first-run'],
})
try {
  const context = await browser.newContext({
    locale: 'zh-CN', viewport: { width: 1280, height: 880 }, serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  let mine = 0, posts = 0
  let votes = { a: 4, b: 6 }, secondRound = false
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await context.routeWebSocket('**/*', socket => socket.close())
  await context.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.isNavigationRequest() && url.origin === origin) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="zh"><meta charset="utf-8"><title>模拟直播间</title><body></body></html>' })
    }
    const reply = data => route.fulfill({ headers, json: { code: 0, data } })
    if (url.hostname === 'api.bilibili.com' && url.pathname === '/x/web-interface/nav') {
      return reply({ isLogin: Boolean((await context.cookies()).find(c => c.name === 'DedeUserID')), mid: 123 })
    }
    if (url.hostname === 'api.bilibili.com' && url.pathname === '/x/v2/history/toview/web') {
      return reply({ list: [], count: 0 })
    }
    if (url.hostname !== 'api.live.bilibili.com') return route.abort()
    const api = url.pathname.split('/').pop()
    const prophet = {
      prophet_id: 71, prophet_status: 1, question: { question: '哪一队会先到达终点？', answer_a: '红队', answer_b: '蓝队' },
      answer_count: votes, smh_spend: 2, count_down_time: Math.floor(Date.now() / 1000) + 120,
      correct_answer: 0, publish_time: 1700000000,
    }
    if (req.method() === 'POST') posts++
    switch (api) {
      case 'room_init': return reply({ uid: url.searchParams.get('id') === '654' ? 780 : 777 })
      case 'getTimestamp': return reply({ timestamp: Math.floor(Date.now() / 1000) })
      case 'get_by_user': return reply({
        prophets: url.searchParams.get('anchor_id') === '780' ? [] : [
          { prophet, my_answer: mine },
          ...(secondRound ? [{ prophet: { ...prophet, prophet_id: 72,
            question: { ...prophet.question, question: '下一场谁获胜？' }, answer_count: { a: 2, b: 8 },
          }, my_answer: 0 }] : []),
        ],
        user_smh_num: 20 - 2 * posts,
      })
      case 'is_in_fans_group': return reply({ smh_num: 20 })
      case 'hsitory_user': return reply({ prophet_history: [{
        prophet: { ...prophet, prophet_id: 54, prophet_status: 3, correct_answer: 2 },
        my_answer: 2, anchor_name: '测试主播', smh_num_change: 3,
      }] })
      case 'user_join':
        assert.equal(req.method(), 'POST')
        mine = Number(new URLSearchParams(req.postData()).get('answer'))
        assert.equal(mine, 2)
        return reply({})
      default: return route.abort()
    }
  })
  await context.addCookies(['DedeUserID', 'bili_jct'].map((name, i) => ({
    name, value: i ? 'fixture-only' : '123', domain: '.bilibili.com', path: '/', secure: true,
  })))
  await page.addInitScript({ content: `
    window.unsafeWindow = window;
    window.GM_info = {script:{name:'Bilibili Evolved',description:'offline test',version:'2.12.0'},scriptMetaStr:'',scriptHandler:'fixture',version:'1'};
    window.GM_getValue=(k,d)=>JSON.parse(localStorage.getItem('gm:'+k)||'null')??d;
    window.GM_setValue=(k,v)=>localStorage.setItem('gm:'+k,JSON.stringify(v));
    window.GM_deleteValue=k=>localStorage.removeItem('gm:'+k);
    window.GM_registerMenuCommand=()=>1; window.GM_unregisterMenuCommand=()=>{};
    window.GM_xmlhttpRequest=d=>{setTimeout(()=>d.onerror?.({status:503}),0);return{abort(){}}};
  ` + lodash + "\n;document.addEventListener('DOMContentLoaded',()=>{\n" + host + '\n},{once:true});' })
  await page.goto(origin + '/321')
  await page.getByTitle('设置', { exact: true }).first().click()
  await page.locator('.component-tags-preview').hover()
  await page.getByText('功能库', { exact: true }).first().click()
  const picker = page.waitForEvent('filechooser')
  await page.getByText('本地浏览', { exact: true }).click()
  await (await picker).setFiles(artifact)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('gm:userComponents') || '{}').livePrediction)
  await page.reload()
  const showWidgets = () => page.getByTitle('功能', { exact: true }).first().click()
  const widget = page.locator('.widget-item').filter({ hasText: '直播预言' })
  const dialog = page.locator('dialog[open]')
  const firstCard = dialog.locator('article').filter({ hasText: '哪一队会先到达终点？' })
  const checkSplit = async (card, a, b) => {
    const bar = card.locator('.be-prediction-split')
    assert.equal(await bar.count(), 1, 'Each question needs exactly one vote bar.')
    assert.equal(await bar.getAttribute('role'), 'img')
    const label = await bar.getAttribute('aria-label')
    const total = a + b
    const legend = await card.locator('.be-prediction-legend').innerText()
    if (!total) assert.match(legend, /暂无投票/)
    for (const [name, value] of [['红队', a], ['蓝队', b]]) {
      const part = (label || '').split(name)[1]?.split(/红队|蓝队/)[0] || ''
      const percent = total ? Math.round(value * 100 / total) : 0
      assert.match(part, new RegExp(`(?:^|[^0-9])(?:${value}\\s*[人票]|${percent}\\s*[%％])`), 'Accessible vote label: ' + label)
      if (total) assert.match(legend, new RegExp(`${name}\\s*${percent}[%％]`))
    }
    const { width, height, trackColor, fills } = await bar.evaluate(el => {
      const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const color = item => {
        pixel.clearRect(0, 0, 1, 1)
        pixel.fillStyle = getComputedStyle(item).backgroundColor
        pixel.fillRect(0, 0, 1, 1)
        return [...pixel.getImageData(0, 0, 1, 1).data]
      }
      return { width: el.clientWidth, height: el.clientHeight, trackColor: color(el), fills: Array.from(el.querySelectorAll(':scope > span'), span => {
        const { width: w, height, left, right, top } = span.getBoundingClientRect()
        return { w, height, left, right, top, color: color(span) }
      }) }
    })
    assert.ok(width > 0 && height > 0 && await bar.isVisible(), 'Vote track must occupy visible space.')
    assert.equal(fills.length, 2, 'A and B must share one track.')
    for (const [index, n] of [a, b].entries()) {
      const { w, height, color: [r, g, blue, alpha] } = fills[index]
      const expected = total ? width * n / total : 0
      assert.ok(Math.abs(w - expected) <= 1, `Split ${a}:${b}, segment ${index}: ${w}px != ${expected}px`)
      if (n) {
        assert.ok(height > 0 && alpha >= 180, 'Non-zero fill must be visible.')
        assert.ok(index === 0 ? r > g + 24 && r > blue && blue > g : blue > r + 24 && blue > g, 'A must be pink and B blue.')
      }
    }
    if (a && b) {
      assert.ok(Math.abs(fills[0].right - fills[1].left) <= 1 && Math.abs(fills[0].top - fills[1].top) <= 1 &&
        Math.abs(fills[0].height - fills[1].height) <= 1,
        'A and B must be contiguous on the same line.')
    } else if (!total) {
      const rgb = trackColor.slice(0, 3)
      assert.ok(Math.max(...rgb) - Math.min(...rgb) <= 36, 'Zero votes must leave a neutral track.')
    }
  }
  await showWidgets()
  await widget.click()
  await dialog.getByText('哪一队会先到达终点？', { exact: true }).waitFor()
  // Model the live page's global heading color without assigning a component palette in the test.
  await page.addStyleTag({ content: 'body h3 { color: #e0e0e0 !important }' })
  const themes = [
    { name: 'light', site: 'light', system: 'light', dark: false },
    { name: 'site-dark', site: 'dark', system: 'light', dark: true },
    { name: 'site-light-over-system', site: 'light', system: 'dark', dark: false },
    { name: 'be-dark-over-site', be: true, site: 'light', system: 'light', dark: true },
    { name: 'integrated-dark', integrated: true, system: 'light', dark: true },
    { name: 'system-dark', system: 'dark', dark: true },
    { name: 'system-light', system: 'light', dark: false },
  ]
  const failures = []
  const checkTheme = async (theme, stage, probes) => {
    await page.emulateMedia({ colorScheme: theme.system, reducedMotion: 'reduce' })
    await page.evaluate(({ site, be, integrated }) => {
      if (site) document.documentElement.setAttribute('lab-style', site)
      else document.documentElement.removeAttribute('lab-style')
      document.body.classList.toggle('dark', Boolean(be || integrated))
      document.body.classList.toggle('integrated-dark', Boolean(integrated))
    }, theme)
    const { surface, samples } = await dialog.evaluate((root, selectors) => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const rgba = css => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = css
        ctx.fillRect(0, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 1, 1).data, n => n / 255)
      }
      const over = (fg, bg) => {
        const a = fg[3] + bg[3] * (1 - fg[3])
        return [...fg.slice(0, 3).map((v, i) => a ? (v * fg[3] + bg[i] * bg[3] * (1 - fg[3])) / a : 0), a]
      }
      const luminance = color => {
        const [r, g, b] = color.map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
        return .2126 * r + .7152 * g + .0722 * b
      }
      const samples = Object.entries(selectors).map(([name, selector]) => {
        const el = root.querySelector(selector)
        if (!el || !el.innerText.trim() || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return [name, 0]
        // Flatten transparent button backgrounds and ancestor opacity against the opaque dialog.
        let ink = rgba(getComputedStyle(el).color), paper = [0, 0, 0, 0]
        for (let layer = el; layer; layer = layer.parentElement) {
          const style = getComputedStyle(layer)
          const bg = rgba(style.backgroundColor)
          ink = over(ink, bg); paper = over(paper, bg)
          ink[3] *= Number(style.opacity); paper[3] *= Number(style.opacity)
          if (layer === root) break
        }
        if (Math.min(ink[3], paper[3]) < .99) return [name, 0]
        const [low, high] = [luminance(ink), luminance(paper)].sort((a, b) => a - b)
        return [name, (high + .05) / (low + .05)]
      })
      return { surface: luminance(rgba(getComputedStyle(root).backgroundColor)), samples }
    }, probes)
    if (theme.dark ? surface > .24 : surface < .60) failures.push(`${theme.name}/${stage}: wrong panel brightness (${surface.toFixed(2)})`)
    for (const [name, ratio] of samples) {
      if (ratio < 4.5) failures.push(`${theme.name}/${stage}/${name}: ${ratio.toFixed(2)}:1 < 4.5:1`)
    }
    if (stage === 'card' && process.env.SCREENSHOT_DIR && ['light', 'site-dark'].includes(theme.name)) {
      fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await dialog.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, theme.dark ? 'dark.png' : 'light.png'), animations: 'disabled' })
    }
  }
  for (const theme of themes) {
    await checkTheme(theme, 'card', {
      title: 'header h2', question: 'article h3', wallet: '.be-prediction-wallet',
      body: 'article p', answer: '.be-prediction-option strong', secondary: '.be-prediction-option small',
      selectedTab: 'nav [aria-pressed="true"]',
    })
    if (['light', 'site-dark'].includes(theme.name)) await checkSplit(firstCard, 4, 6)
  }
  // Drive the normal list poll, not Vue or component internals; the independent second question stays 20:80.
  for (const [a, b] of [[0, 0], [10, 0], [0, 10], [4, 6]]) {
    votes = { a, b }
    secondRound = a !== 4
    await firstCard.locator('.be-prediction-option small').first().filter({ hasText: new RegExp(`^\\s*${a}\\s*人`) }).waitFor()
    await firstCard.locator('.be-prediction-option small').nth(1).filter({ hasText: new RegExp(`^\\s*${b}\\s*人`) }).waitFor()
    await checkSplit(firstCard, a, b)
    if (secondRound) await checkSplit(dialog.locator('article').filter({ hasText: '下一场谁获胜？' }), 2, 8)
  }
  assert.equal(await dialog.locator('article').count(), 1)
  await dialog.getByRole('button', { name: /红队/ }).click()
  await dialog.getByText('2 硬币', { exact: true }).waitFor()
  for (const theme of themes) {
    await checkTheme(theme, 'confirmation', {
      title: 'h3', answer: 'p strong', primary: '.be-prediction-actions .primary',
    })
  }
  await dialog.getByRole('button', { name: '取消' }).click()
  assert.equal(posts, 0)
  await dialog.getByRole('button', { name: /蓝队/ }).click()
  await dialog.getByRole('button', { name: '确认参与' }).click()
  await dialog.getByText('我的选择', { exact: true }).waitFor()
  for (const theme of themes.filter(t => ['light', 'site-dark'].includes(t.name))) {
    await checkTheme(theme, 'result', { selectedAnswer: '.be-prediction-option > span' })
  }
  assert.equal(posts, 1)
  await dialog.getByRole('button', { name: '我的历史' }).click()
  await dialog.getByText(/测试主播/).waitFor()
  await page.evaluate(() => { history.pushState({}, '', '/blanc/654'); document.title = '另一间模拟直播间' })
  await dialog.waitFor({ state: 'hidden' })
  await widget.click()
  await dialog.getByText('本场暂无预言。', { exact: true }).waitFor()
  await context.clearCookies()
  await page.reload()
  await showWidgets()
  await widget.click()
  await dialog.getByText(/请先登录/).waitFor()
  assert.equal(posts, 1)
  await dialog.getByRole('button', { name: '关闭直播预言' }).click()
  await page.getByTitle('设置', { exact: true }).first().click()
  await page.locator('.component-settings[data-name="livePrediction"]').click()
  page.once('dialog', d => d.accept())
  await page.locator('.component-detail').getByText('卸载', { exact: true }).click()
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('gm:userComponents') || '{}').livePrediction)
  await page.reload()
  await showWidgets()
  await page.locator('.widgets-panel').waitFor()
  assert.equal(await widget.count(), 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(failures, [], 'Theme/contrast regressions (missing or invisible text scores 0).')
  console.log('PASS: local import, light/dark text contrast ≥4.5:1, per-question pink/blue votes (40:60, empty, both 100% extremes, live updates), cancel=0 POST, confirm=1 POST, history, room switch, logged out, uninstall.')
} finally {
  await browser.close()
}
