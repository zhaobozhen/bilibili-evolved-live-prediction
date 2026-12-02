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
  const match = { question: '本局率先拿到赛点的队伍是？', answer_a: '蓝方战队', answer_b: '红方战队' }
  const waiting = { question: '上一局的比赛时长超过 30 分钟吗？', answer_a: '超过 30 分钟', answer_b: '不超过' }
  const longAnswer = '蓝方超长选项名称' + 'Championship'.repeat(7)
  let votes = { a: 288, b: 432 }, narrow = false
  const calls = new Set()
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
    calls.add(api)
    const prophet = {
      prophet_id: 71, prophet_status: 1, question: narrow ? { ...match, answer_a: longAnswer } : match,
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
          { prophet: { ...prophet, prophet_id: 72, prophet_status: 2, question: waiting,
            answer_count: { a: 156, b: 624 }, count_down_time: 0 }, my_answer: 1 },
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
        assert.equal(new URLSearchParams(req.postData()).get('prophet_id'), '71')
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
  const firstCard = dialog.locator('article').filter({ hasText: match.question })
  const waitingCard = dialog.locator('article').filter({ hasText: waiting.question })
  const checkSplit = async (card, a, b, question = match) => {
    const graphic = card.getByRole('img', { name: /投票占比/ })
    assert.equal(await graphic.count(), 1, 'Each question needs one accessible tally.')
    const bar = card.locator('.be-prediction-split')
    const counts = graphic.locator('.be-prediction-counts > span')
    assert.deepEqual((await counts.allTextContents()).map(s => s.trim()), [String(a), String(b)], 'Both end labels show raw votes, even for zero.')
    const label = await graphic.getAttribute('aria-label')
    const total = a + b
    for (const [name, value, other] of [[question.answer_a, a, question.answer_b], [question.answer_b, b, question.answer_a]]) {
      const part = (label || '').split(name).at(-1).split(other)[0]
      const percent = total ? Math.round(value * 100 / total) : 0
      assert.ok(label.includes(name))
      assert.match(part, new RegExp(`(?:^|[^0-9])${value}\\s*[人票]`), label)
      if (total) assert.match(part, new RegExp(`(?:^|[^0-9])${percent}\\s*[%％]`), label)
    }
    const { width, height, trackColor, fills, inks } = await bar.evaluate(el => {
      const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const color = (item, prop = 'backgroundColor') => {
        pixel.clearRect(0, 0, 1, 1)
        pixel.fillStyle = getComputedStyle(item)[prop]
        pixel.fillRect(0, 0, 1, 1)
        return [...pixel.getImageData(0, 0, 1, 1).data]
      }
      const inks = Array.from(el.parentElement.querySelectorAll('.be-prediction-counts > span'), n => color(n, 'color'))
      const trackColor = color(el)[3] ? color(el) : color(el.parentElement)
      return { width: el.clientWidth, height: el.clientHeight, trackColor, inks, fills: Array.from(el.querySelectorAll(':scope > span'), span => {
        const { width: w, height, left, right, top } = span.getBoundingClientRect()
        return { w, height, left, right, top, color: color(span) }
      }) }
    })
    assert.ok(width > 0 && height > 0 && await bar.isVisible(), 'Vote track must occupy visible space.')
    assert.equal(fills.length, 2, 'A and B must share one track.')
    const [track, left, right] = await Promise.all([bar, counts.first(), counts.last()].map(el => el.boundingBox()))
    assert.ok(left.x >= track.x - 1 && right.x + right.width <= track.x + track.width + 1 &&
      left.x + left.width / 2 < track.x + width / 3 && right.x + right.width / 2 > track.x + 2 * width / 3,
    'Raw vote counts stay at opposite ends of the bar.')
    // Labels are painted over sibling fills, not their DOM ancestors; the 0 end sits on the winning color.
    for (const [i, rect] of [left, right].entries()) {
      const x = rect.x + rect.width / 2
      const bg = fills.find(f => f.w > 0 && x >= f.left && x < f.right)?.color || trackColor
      assert.ok(rect.y < track.y + track.height && rect.y + rect.height > track.y, 'Vote count must overlay its bar.')
      assert.ok(contrast(inks[i].map(c => c / 255), bg.map(c => c / 255)) >= 4.5, 'Vote count must contrast with the fill under it.')
    }
    for (const [index, n] of [a, b].entries()) {
      const { w, height, color: [r, g, blue, alpha] } = fills[index]
      const expected = total ? width * n / total : 0
      assert.ok(Math.abs(w - expected) <= 1, `Split ${a}:${b}, segment ${index}: ${w}px != ${expected}px`)
      if (n) {
        assert.ok(height > 0 && alpha >= 180, 'Non-zero fill must be visible.')
        assert.ok(index === 0 ? blue > r + 24 && blue > g : r > g + 24 && r > blue && blue > g, 'A must be blue and B pink.')
      }
    }
    if (a && b) {
      assert.ok(Math.abs(fills[0].right - fills[1].left) <= 1 && Math.abs(fills[0].top - fills[1].top) <= 1 &&
        Math.abs(fills[0].height - fills[1].height) <= 1,
        'A and B must be contiguous on the same line.')
    } else if (!total) {
      assert.ok(await graphic.getByText('暂无投票').isVisible())
      const rgb = trackColor.slice(0, 3)
      assert.ok(Math.max(...rgb) - Math.min(...rgb) <= 36, 'Zero votes must leave a neutral track.')
    }
  }
  await showWidgets()
  await widget.click()
  await firstCard.getByRole('heading', { name: match.question }).waitFor()
  await dialog.getByRole('heading', { name: '预言', exact: true }).waitFor()
  await waitingCard.locator('.be-prediction-meta').filter({ hasText: /等待结算/ }).waitFor()
  await waitingCard.getByRole('button', { pressed: true, name: /我的选择/ }).waitFor()
  const boxes = (...els) => Promise.all(els.map(el => el.boundingBox()))
  const checkColumns = async () => {
    const [a, vs, b] = await boxes(firstCard.locator('button[data-side="a"]'), firstCard.getByText('VS', { exact: true }),
      firstCard.locator('button[data-side="b"]'))
    assert.ok(a && vs && b && Math.abs(a.y - b.y) <= 2 && a.x + a.width <= b.x + 1 &&
      a.x + a.width / 2 < vs.x + vs.width / 2 && vs.x + vs.width / 2 < b.x + b.width / 2, 'Expected A  VS  B on one row.')
  }
  await checkColumns()
  const [title, meta] = await boxes(firstCard.locator('h3'), firstCard.locator('.be-prediction-meta'))
  assert.ok(title.x + title.width <= meta.x + 2 && Math.max(title.y, meta.y) < Math.min(title.y + title.height, meta.y + meta.height),
    'Desktop question and status should share the card heading row.')
  const footer = dialog.locator('footer')
  assert.match(await footer.locator('.be-prediction-wallet').innerText(), /20/)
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
  const luminance = rgb => {
    const [r, g, b] = rgb.map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
    return .2126 * r + .7152 * g + .0722 * b
  }
  const contrast = (fg, bg) => {
    const [low, high] = [luminance(fg), luminance(bg)].sort((a, b) => a - b)
    return (high + .05) / (low + .05)
  }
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
        return [name, [ink, paper]]
      })
      return { surface: rgba(getComputedStyle(root).backgroundColor), samples }
    }, probes)
    if (theme.dark ? luminance(surface) > .24 : luminance(surface) < .60) failures.push(`${theme.name}/${stage}: wrong panel brightness`)
    for (const [name, colors] of samples) {
      const ratio = colors ? contrast(...colors) : 0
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
      status: '.be-prediction-meta', answer: '.be-prediction-option strong',
      secondary: '.be-prediction-option small', selected: '.be-prediction-tag',
      history: 'footer button:last-of-type',
    })
    if (['light', 'site-dark'].includes(theme.name)) await checkSplit(firstCard, 288, 432)
  }
  for (const name of ['预言规则', '了解硬币']) {
    await dialog.getByRole('button', { name }).click()
    await dialog.getByText('预言和硬币', { exact: true }).waitFor()
    await dialog.getByRole('button', { name: '收起说明' }).click()
    assert.ok(await firstCard.isVisible())
  }
  narrow = true
  await page.setViewportSize({ width: 360, height: 440 })
  await firstCard.getByText(longAnswer, { exact: true }).waitFor()
  await checkColumns()
  const scroller = dialog.locator('.be-prediction-scroll')
  const initialFooter = await footer.boundingBox()
  assert.ok(initialFooter.y >= 0 && initialFooter.y + initialFooter.height <= 441, 'Footer must be inside the narrow viewport.')
  const moved = await scroller.evaluate(el => {
    if (el.scrollWidth > el.clientWidth + 1) return false
    el.scrollTop = el.scrollHeight
    return el.scrollTop > 0
  })
  assert.ok(moved, 'Long choices must wrap without horizontal overflow; cards should scroll vertically.')
  assert.ok(Math.abs((await footer.boundingBox()).y - initialFooter.y) <= 1, 'Scrolling cards must not move the footer.')
  await scroller.evaluate(el => { el.scrollTop = 0 })
  narrow = false
  await page.setViewportSize({ width: 1280, height: 880 })
  // Drive the normal list poll, not Vue or component internals; the independent second question stays 20:80.
  for (const [a, b] of [[0, 0], [10, 0], [0, 10], [288, 432]]) {
    votes = { a, b }
    const counts = firstCard.locator('.be-prediction-counts > span')
    await counts.first().filter({ hasText: new RegExp(`^\\s*${a}\\s*$`) }).waitFor()
    await counts.last().filter({ hasText: new RegExp(`^\\s*${b}\\s*$`) }).waitFor()
    await checkSplit(firstCard, a, b)
    await checkSplit(waitingCard, 156, 624, waiting)
  }
  assert.equal(await dialog.locator('article').count(), 2)
  await firstCard.locator('button[data-side="a"]').click()
  await dialog.getByText('2 硬币', { exact: true }).waitFor()
  for (const theme of themes) {
    await checkTheme(theme, 'confirmation', {
      title: '.be-prediction-confirm h3', answer: '.be-prediction-confirm strong', primary: '.be-prediction-actions .primary',
    })
  }
  await dialog.getByRole('button', { name: '取消' }).click()
  assert.equal(posts, 0)
  await firstCard.locator('button[data-side="b"]').click()
  await dialog.getByRole('button', { name: '确认参与' }).click()
  await firstCard.getByRole('button', { pressed: true, name: /我的选择/ }).waitFor()
  for (const theme of themes.filter(t => ['light', 'site-dark'].includes(t.name))) {
    await checkTheme(theme, 'result', { selectedAnswer: '.be-prediction-tag' })
  }
  assert.equal(posts, 1)
  await footer.getByRole('button', { name: '预言历史' }).click()
  await dialog.getByText(/测试主播/).waitFor()
  await footer.getByRole('button', { name: '返回本场' }).click()
  await firstCard.getByRole('button', { pressed: true, name: /我的选择/ }).waitFor()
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
  for (const api of ['room_init', 'get_by_user', 'is_in_fans_group', 'user_join', 'hsitory_user']) assert.ok(calls.has(api), api)
  assert.deepEqual(errors, [])
  assert.deepEqual(failures, [], 'Theme/contrast regressions (missing or invisible text scores 0).')
  console.log('PASS: import, light/dark contrast ≥4.5:1, blue A vs pink B, raw vote labels/empty/100%, narrow scrolling, help/history, cancel=0 POST, confirm=1 POST, room switch, logged out, uninstall.')
} finally {
  await browser.close()
}
