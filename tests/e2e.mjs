// 실제 크롬으로 주요 기능을 확인한다.  npm run build && npm test   (다른 주소: E2E_URL=https://... npm test)
import { chromium } from 'playwright'
import { preview } from 'vite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let URL_ = process.env.E2E_URL, server
if (!URL_) {
  server = await preview({ preview: { port: 4499 }, logLevel: 'error' })
  URL_ = server.resolvedUrls.local[0]
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inso-'))
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'chrome' })
let fail = 0, pass = 0
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : '  ' + extra}`) }

async function open(opt = {}) {
  const ctx = opt.ctx ?? (await browser.newContext({ viewport: { width: 1280, height: 850 }, permissions: ['clipboard-read', 'clipboard-write'], ...opt }))
  const p = await ctx.newPage()
  p.problems = []
  p.on('pageerror', (e) => p.problems.push(e.message))
  p.on('console', (m) => m.type() === 'error' && p.problems.push(m.text()))
  p.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && new URL(r.url()).origin !== new URL(URL_).origin) p.problems.push('외부 요청 ' + r.url()) })
  await p.goto(URL_)
  await p.waitForSelector('.ink')
  await settle(p)
  return p
}
const settle = async (p) => {
  await p.waitForTimeout(200)
  await p.waitForFunction(() => /px$/.test(document.querySelector('.px').textContent))
  await p.waitForTimeout(80)
}
/** EXIF 가 들어 있는 시험용 사진. 왼쪽은 붉고 오른쪽은 푸르다. */
async function makePhoto(p, w = 600, h = 400) {
  const b64 = await p.evaluate(([w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, '#b43c28'); g.addColorStop(1, '#2850a0'); x.fillStyle = g; x.fillRect(0, 0, w, h)
    x.fillStyle = '#fff'; for (let i = 0; i < 12; i++) x.fillRect(i * 50, 40 + i * 25, 30, 18)
    return c.toDataURL('image/jpeg', 0.95).split(',')[1]
  }, [w, h])
  const j = Buffer.from(b64, 'base64')
  const tiff = Buffer.from('49492a000800000001000f010200080000001a00000000000000534543524554210000'.slice(0, 68), 'hex')
  const body = Buffer.concat([Buffer.from('Exif\0\0'), tiff])
  const len = Buffer.alloc(2); len.writeUInt16BE(body.length + 2)
  return Buffer.concat([j.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, body, j.subarray(2)])
}
const addPhoto = async (p, ...a) => {
  await p.setInputFiles('[data-testid=photo-file]', { name: 'a.jpg', mimeType: 'image/jpeg', buffer: await makePhoto(p, ...a) })
  await settle(p)
}
const dump = `(c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); return { w: c.width, h: c.height, d: btoa(s) } }`
const raw = (r) => ({ ...r, d: Buffer.from(r.d, 'base64') })
const pixels = async (p) => raw(await p.evaluate(`(${dump})(document.querySelector('[data-testid=result]'))`))
const decode = async (p, buf, type) => raw(await p.evaluate(`(async () => {
  const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob('${buf.toString('base64')}'), (c) => c.charCodeAt(0))], { type: '${type}' }))
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
  c.getContext('2d').drawImage(bmp, 0, 0)
  return (${dump})(c)
})()`))
const diff = (a, b, y0 = 0, y1 = a.h) => {
  if (a.w !== b.w || a.h !== b.h) return { max: 999, mean: 999 }
  let max = 0, sum = 0
  for (let i = y0 * a.w * 4; i < y1 * a.w * 4; i++) { const v = Math.abs(a.d[i] - b.d[i]); sum += v; if (v > max) max = v }
  return { max, mean: sum / ((y1 - y0) * a.w * 4) }
}
const has = (a, hex, tol = 6) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); let n = 0
  for (let i = 0; i < a.d.length; i += 4) if (c.every((v, k) => Math.abs(a.d[i + k] - v) <= tol)) n++
  return n
}
const tab = (p, t) => p.click(`nav button:text-is("${t}")`)
const preset = async (p, n) => {
  await tab(p, '사이버 풍화')
  if (!(await p.locator('.advanced').evaluate((d) => d.open))) await p.click('.advanced summary')
  await p.click(`.presets button:text-is("${n}")`); await settle(p) }
const lines = (p, i = 0) => p.evaluate((i) => [...document.querySelectorAll('.ProseMirror')[i].children].map((e) => e.textContent), i)
const paste = (p, text) => p.evaluate((t) => {
  const dt = new DataTransfer(); dt.setData('text/plain', t); dt.setData('text/html', '<b>' + t + '</b>')
  document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
}, text)
const grab = async (p, menu, item) => {
  await p.click(`.top button:text-is("${menu}")`)
  const [d] = await Promise.all([p.waitForEvent('download'), p.click(`.pop button:text-is("${item}")`)])
  return { name: d.suggestedFilename(), buf: fs.readFileSync(await d.path()) }
}
const setNum = async (p, label, v) => { const i = p.getByLabel(label, { exact: true }).last(); await i.fill(String(v)); await i.press('Enter'); await settle(p) }
const clean = (p, n) => ok(`${n}: 오류·외부 전송 없음`, p.problems.length === 0, p.problems.join(' | '))

const TEXT = '"이거....  두칸   세칸"\n\n   앞에 공백 셋\n"아 진짜...ㅠ_ㅠ ^^;; ㄱ-"\n\n\n"맞춤법 않고쳐 안되 됬어"\n끝 공백  '

const groups = {
  async 글자() {
    const p = await open()
    await preset(p, '원본')
    const box = await p.locator('.ProseMirror').first().boundingBox()
    await p.mouse.click(box.x + 40, box.y + 12)
    ok('결과물을 누르면 바로 편집된다', await p.evaluate(() => document.activeElement.classList.contains('ProseMirror')))
    ok('커서만 두면 그 줄에 적용', (await p.textContent('[data-testid=target]')).includes('줄'))
    await p.keyboard.press('Control+a')
    await paste(p, TEXT)
    ok('여러 줄 붙여넣기: 공백·빈 줄·특수문자 그대로', JSON.stringify(await lines(p)) === JSON.stringify(TEXT.split('\n')), JSON.stringify(await lines(p)))
    await p.keyboard.press('Control+z')
    ok('실행 취소', (await lines(p))[0] === '"너 지금 어디야"')
    await p.keyboard.press('Control+y')
    ok('다시 실행', (await lines(p)).length === TEXT.split('\n').length)

    // 한글 조합 입력
    await p.keyboard.press('Control+End')
    const cdp = await p.context().newCDPSession(p)
    for (const t of ['ㄱ', '가', '간']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '간' })
    await cdp.send('Input.insertText', { text: '다' })
    ok('한글 조합 입력', (await lines(p)).at(-1) === '끝 공백  간다', (await lines(p)).at(-1))

    // 단어 하나만 색 바꾸기
    await p.locator('.ProseMirror p').first().dblclick({ position: { x: 14, y: 10 } })
    ok('끌어 고른 글자에 적용', (await p.textContent('[data-testid=target]')).includes('고른'))
    await p.click('[aria-label="자주색"]')
    const colored = await p.evaluate(() => [...document.querySelectorAll('.ProseMirror span[data-ink]')].map((s) => s.textContent).join(''))
    ok('일부 글자에만 색', colored.length > 0 && colored.length < 6, colored)
    await p.locator('.ProseMirror p').nth(3).click({ position: { x: 20, y: 10 } })
    const hex = p.getByLabel('글자색 HEX 코드')
    await hex.fill('#00aa55')
    await p.click('button:text-is("결과 보기")')
    await settle(p)
    const a = await pixels(p)
    ok('색상 코드가 커서가 있는 줄에만 들어간다', await p.evaluate(() => [...document.querySelectorAll('.ProseMirror p')].filter((e) => e.innerHTML.includes('0, 170, 85')).length === 1))
    ok('색이 최종 픽셀에 나온다', has(a, '#923C70') > 5 && has(a, '#00aa55') > 20 && has(a, '#191919') > 50, [has(a, '#923C70'), has(a, '#00aa55')].join())
    ok('편집을 마치면 전체 적용', (await p.textContent('[data-testid=target]')).includes('전체'))

    // 글꼴·크기·간격·정렬
    const h0 = a.h
    await setNum(p, '줄 간격 숫자', 3)
    ok('줄 간격이 결과 높이에 반영', (await pixels(p)).h > h0 * 1.4)
    await p.click('.fontnow')
    ok('글꼴 목록이 자기 글꼴로 보인다', await p.evaluate(() => { const r = [...document.querySelectorAll('.fontrow button[role=option]')]; return r.length === 12 && !document.querySelector('.fontrow small') && r[4].style.fontFamily.includes('Nanum Pen') }))
    const before = await pixels(p)
    await p.click('.fontrow button:has-text("어비 라미체")')
    await settle(p)
    ok('글꼴이 결과에 반영', diff(before, await pixels(p)).max > 50)
    await p.click('button:text-is("가운데")'); await settle(p)
    ok('정렬', await p.evaluate(() => getComputedStyle(document.querySelector('.ProseMirror p')).textAlign === 'center'))
    clean(p, '글자')
  },

  async 출처() {
    const p = await open()
    await p.click('button:text-is("출처")')
    await p.fill('.field:has-text("작품명") input', '첫눈오는날')
    await p.fill('.field:has-text("인물") input', '민서&준호')
    await p.click('.formats button >> nth=1'); await settle(p)
    ok('출처 양식', (await lines(p, 1))[0] === 'by.첫눈오는날 민서&준호', (await lines(p, 1))[0])
    await p.fill('.field:has-text("인물") input', '민서'); await settle(p)
    ok('작품명·인물을 고치면 출처도 바뀐다', (await lines(p, 1))[0] === 'by.첫눈오는날 민서')
    const h = (await pixels(p)).h
    await p.click('label:has-text("출처 넣기")'); await settle(p)
    ok('출처 숨기기', (await pixels(p)).h < h)
    clean(p, '출처')
  },

  async 줄바꿈일치() {
    for (const dpr of [1, 1.5]) {
      const p = await open({ deviceScaleFactor: dpr })
      await p.locator('.ProseMirror').first().click()
      await p.keyboard.press('Control+a')
      await paste(p, '유빈이가 가리킨 저별... 다른 어떤 별 보다도 더 밝게 빛나고 있다. 그리고 그날   밤은 아주 길었다 abc def'.repeat(3))
      await settle(p)
      const r = await p.evaluate(() => {
        const s = document.querySelectorAll('.slot'), el = document.querySelector('.ProseMirror')
        return { body: el.offsetHeight, gap: parseFloat(s[1].style.top) - parseFloat(s[0].style.top) - 14 }
      })
      ok(`편집 화면과 최종 배치의 줄 수가 같다 (배율 ${dpr})`, Math.abs(r.body - r.gap) <= 1, JSON.stringify(r))
      clean(p, '줄바꿈')
    }
  },

  async 사진() {
    const p = await open()
    await preset(p, '원본')
    await addPhoto(p)
    const a = await pixels(p)
    ok('기본 폭 380px, 원본 비율', a.w === 380 && (await p.evaluate(() => document.querySelector('.photo').style.height)) === '253px')
    await tab(p, '사진')
    await p.click('button:text-is("납작하게")'); await settle(p)
    ok('납작하게 왜곡', (await p.evaluate(() => document.querySelector('.photo').style.height)) === '182px')
    await p.click('button:text-is("칸 채우기")')
    await setNum(p, '확대 숫자', 2)
    const b0 = await pixels(p), bx = await p.locator('.photo').boundingBox()
    await p.mouse.move(bx.x + 200, bx.y + 80); await p.mouse.down(); await p.mouse.move(bx.x + 120, bx.y + 60, { steps: 4 }); await p.mouse.up(); await settle(p)
    ok('사진을 끌어 위치 조절', diff(b0, await pixels(p), 0, 180).mean > 3)
    await p.click('label:has-text("비율 고정")')
    await setNum(p, '가로 비율 숫자', 200)
    ok('가로·세로 비율 따로', (await p.getByLabel('세로 비율 숫자').inputValue()) === '100')
    for (const k of ['밝기', '대비', '채도', '색온도', '흐림', '선명도']) {
      const x = await pixels(p); await setNum(p, k + ' 숫자', 60)
      ok(`${k} 조절`, diff(x, await pixels(p), 0, 180).mean > 0.2)
    }
    for (const [k, v] of [['해상도', 12], ['JPEG 품질', 4]]) {
      const x = await pixels(p); await setNum(p, k + ' 숫자', v)
      ok(`${k} 조절`, diff(x, await pixels(p), 0, 180).mean > 0.2)
    }
    await p.click('button:text-is("원본 상태로")'); await settle(p)
    ok('원본 상태로 완전히 복구', diff(a, await pixels(p)).max === 0)

    const buf = (await makePhoto(p, 300, 300)).toString('base64')
    const send = (type) => p.evaluate(([b, type]) => {
      const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'x.jpg', { type: 'image/jpeg' }))
      document.body.dispatchEvent(type === 'paste' ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    }, [buf, type])
    await send('paste'); await settle(p)
    ok('클립보드 사진 붙여넣기', (await p.evaluate(() => document.querySelector('.photo').style.height)) === '380px')
    await addPhoto(p); await send('drop'); await settle(p)
    ok('사진 끌어다 놓기', (await p.evaluate(() => document.querySelector('.photo').style.height)) === '380px')
    clean(p, '사진')
  },

  async 자르기() {
    for (const phone of [false, true]) {
      const n = phone ? '폰 ' : ''
      const p = await open(phone ? { viewport: { width: 375, height: 720 }, isMobile: true, hasTouch: true } : {})
      await preset(p, '원본'); await addPhoto(p)
      const a = await pixels(p), h = () => p.evaluate(() => document.querySelector('.photo').style.height)
      await tab(p, '사진'); await p.click('.panel button:text-is("자르기")')
      await p.waitForTimeout(200)
      const b = await p.locator('.croparea').boundingBox()
      ok(n + '자르기 창이 화면 안에 든다', await p.evaluate(() => { const d = document.querySelector('.cropdlg'), r = d.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && d.scrollHeight <= d.clientHeight + 1 }))
      if (process.env.SHOT && phone) await p.screenshot({ path: path.join(process.env.SHOT, 'crop.png') })
      const pull = async (x0, y0, x1, y1) => { await p.mouse.move(b.x + b.width * x0, b.y + b.height * y0); await p.mouse.down(); await p.mouse.move(b.x + b.width * x1, b.y + b.height * y1, { steps: 5 }); await p.mouse.up() }
      await pull(0.998, 0.998, 0.5, 0.998 - 0.002) // 오른쪽 아래 모서리를 왼쪽으로: 폭 절반
      await p.click('.cropdlg footer .main'); await settle(p)
      ok(n + '모서리를 끌어 자르면 비율이 바뀐다', Math.abs(parseInt(await h()) - 507) <= 8, await h())
      const c = await pixels(p)
      const mid = (r, y) => r.d.subarray((y * r.w + 379) * 4, (y * r.w + 379) * 4 + 3)
      ok(n + '잘린 오른쪽은 결과에 없다', mid(c, 5)[0] > mid(a, 5)[0] + 15, [mid(c, 5)[0], mid(a, 5)[0]].join())
      await p.click('.panel button:text-is("자르기")'); await p.click('.cropdlg button:text-is("1:1")'); await p.click('.cropdlg footer .main'); await settle(p)
      ok(n + '비율 고정 1:1', (await h()) === '380px', await h())
      await p.click('.panel button:text-is("자르기")'); await p.click('.cropdlg button:text-is("전체로")'); await p.click('.cropdlg footer .main'); await settle(p)
      ok(n + '전체로 되돌리면 원본과 똑같다', diff(a, await pixels(p)).max === 0)
      clean(p, n + '자르기')
    }
  },

  async 풍화() {
    const p = await open()
    const a = await p.locator('aside').boundingBox(), st = await p.locator('.stage').boundingBox()
    ok('설정은 왼쪽, 결과물은 오른쪽', a.x + a.width <= st.x)
    await tab(p, '사이버 풍화')
    ok('고급 설정은 접혀 있다', !(await p.getByLabel('내부 해상도 숫자').isVisible()))
    await addPhoto(p)
    await preset(p, '원본')
    const o = await pixels(p), ph = 253
    for (const [n, v] of [['다음 카페 스크랩', '22'], ['네이버 블로그 재업로드', '23'], ['출처 불명 저화질 짤', '24'], ['20년간 인터넷을 떠돈 짤', '25'], ['심각한 사이버 풍화', '35']]) {
      await preset(p, n)
      ok(`${n}: 강도 ${v}에서 시작`, (await p.getByLabel('강도 숫자', { exact: true }).last().inputValue()) === v)
    }
    await preset(p, '출처 불명 저화질 짤')
    await setNum(p, '강도 숫자', 66)
    const w = await pixels(p)
    ok('전체 적용: 사진과 글자 모두 변한다', diff(o, w, 0, ph).mean > 3 && diff(o, w, ph).mean > 3)
    ok('글자 원색이 그대로 남지 않는다(덧씌우기 아님)', has(w, '#191919', 2) < has(o, '#191919', 2) * 0.1, `${has(w, '#191919', 2)}/${has(o, '#191919', 2)}`)
    await p.click('button:text-is("사진만")'); await settle(p)
    let x = await pixels(p)
    ok('사진만', diff(o, x, 0, ph).mean > 3 && diff(o, x, ph).max === 0)
    await p.click('button:text-is("대사만")'); await settle(p)
    x = await pixels(p)
    ok('대사만', diff(o, x, 0, ph).max === 0 && diff(o, x, ph).mean > 3)
    await p.click('.seg button:text-is("전체")')
    const ds = []
    for (const v of [0, 25, 50, 75, 100]) { await setNum(p, '강도 숫자', v); ds.push(diff(o, await pixels(p)).mean) }
    ok('통합 강도 0은 원본과 똑같다', ds[0] === 0, String(ds[0]))
    ok('통합 강도를 올릴수록 심해진다', ds.every((v, i) => !i || v > ds[i - 1]), ds.map((v) => v.toFixed(1)).join())
    await setNum(p, '반복 저장 횟수 숫자', 3)
    ok('프리셋 뒤 세부 조절', (await p.getByLabel('반복 저장 횟수 숫자').inputValue()) === '3' && (await p.getByLabel('압축 품질 숫자').inputValue()) !== '100')
    clean(p, '풍화')
  },

  async 세부효과() {
    const p = await open()
    await addPhoto(p, 300, 200)
    await preset(p, '원본')
    const idle = []
    for (const [k, v] of [['내부 해상도', 50], ['흐릿한 보간', 60], ['글자 주변 얼룩', 80], ['네모 블록', 80], ['색상 경계 뭉개짐', 80], ['채도 손실', 80], ['녹색으로 치우침', 80], ['노란색으로 치우침', 80], ['자주색으로 치우침', 80], ['검은색이 회색으로 뜸', 80], ['흰 배경이 탁해짐', 80], ['색상 채널 어긋남', 80], ['컬러 노이즈', 60], ['픽셀 노이즈', 60], ['과도한 샤프닝', 80], ['반복 저장 횟수', 5], ['압축 품질', 20], ['저장할 때마다 어긋남', 80], ['계단 현상', 100]]) {
      const b = await pixels(p); await setNum(p, k + ' 숫자', v)
      if (diff(b, await pixels(p)).mean < 0.02) idle.push(k)
    }
    ok('세부 효과 19개가 저마다 작동', idle.length === 0, idle.join())
    clean(p, '세부효과')
  },

  async 내보내기() {
    const p = await open()
    await addPhoto(p)
    await tab(p, '레이아웃')
    await p.click('label:has-text("출력 크기를 따로")')
    await p.locator('.widths button:text-is("240")').click()
    await setNum(p, '출력 폭', 480)
    const a = await pixels(p)
    ok('최초 크기와 출력 크기를 따로 지정', a.w === 480, String(a.w))
    const png = await grab(p, '다운로드', 'PNG 저장'), jpg = await grab(p, '다운로드', 'JPG 저장')
    ok('PNG = 미리보기 (픽셀 완전 일치)', diff(a, await decode(p, png.buf, 'image/png')).max === 0)
    const d = diff(a, await decode(p, jpg.buf, 'image/jpeg'))
    ok('JPG ≈ 미리보기', d.mean < 0.8 && d.max < 12, JSON.stringify(d))
    ok('EXIF 가 남지 않는다', !jpg.buf.includes('Exif') && !png.buf.includes('eXIf') && !jpg.buf.includes('SECRET'))
    await p.click('.top button:text-is("다운로드")'); await p.click('.pop button:text-is("이미지 복사")')
    await p.waitForSelector('.toast:has-text("복사했습니다")')
    const clip = await p.evaluate(async () => { const [i] = await navigator.clipboard.read(); const b = await i.getType('image/png'); return btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer()).slice(0, 8))) })
    ok('이미지 복사', Buffer.from(clip, 'base64').subarray(1, 4).toString() === 'PNG')
    clean(p, '내보내기')
  },

  async 저장() {
    const p = await open()
    await addPhoto(p)
    await p.setInputFiles('[data-testid=font-file]', 'node_modules/galmuri/dist/Galmuri11-Condensed.ttf'); await p.waitForSelector('.toast:has-text("추가했습니다")')
    await p.click('.fontnow'); await p.click('.fontrow button:has-text("Galmuri11-Condensed")')
    await p.locator('.ProseMirror p').nth(1).dblclick({ position: { x: 45, y: 10 } })
    await p.click('[aria-label="탁한 파랑"]')
    await p.fill('.name', '시험작업')
    await preset(p, '다음 카페 스크랩')
    await p.waitForSelector('.state:text-is("저장됨")')
    const a = await pixels(p)
    await p.reload(); await p.waitForSelector('.ink'); await settle(p)
    ok('새로고침 뒤 그대로 복원 (사진·서식·추가 글꼴·풍화)', diff(a, await pixels(p)).max === 0 && (await p.inputValue('.name')) === '시험작업')

    const f = await grab(p, '저장', '작업 파일로 백업')
    const file = path.join(tmp, 'b.inso'); fs.writeFileSync(file, f.buf)
    ok('백업 파일 이름', f.name === '시험작업.inso', f.name)
    const q = await open()
    await q.setInputFiles('[data-testid=backup-file]', file); await q.waitForSelector('.toast:has-text("가져왔습니다")'); await settle(q)
    ok('다른 브라우저에서 백업 하나로 똑같이 복원', diff(a, await pixels(q)).max === 0)
    await q.locator('.ProseMirror').first().click(); await q.keyboard.type('이어쓰기')
    ok('가져온 작업을 이어서 편집', (await lines(q)).join().includes('이어쓰기'))
    fs.writeFileSync(file, '{"app":"x"}')
    await q.setInputFiles('[data-testid=backup-file]', file); await q.waitForSelector('.toast:has-text("아니에요")')
    ok('엉뚱한 파일은 거절', true)

    await p.click('button:text-is("새 작업")'); await settle(p)
    ok('새 작업은 비어 있다', (await lines(p)).join('') === '')
    await p.waitForTimeout(700)
    await p.click('button:text-is("불러오기")')
    await p.waitForSelector('.works li'); ok('최근 작업 목록', (await p.locator('.works li').count()) === 2)
    const row = p.locator('.works li:has-text("시험작업")').first()
    await row.locator('button:text-is("복제")').click(); await p.waitForSelector('text=시험작업 복사본')
    p.once('dialog', (d) => d.accept())
    await p.locator('.works li').filter({ has: p.locator('b:text-is("시험작업")') }).locator('button:text-is("삭제")').click()
    await p.waitForFunction(() => document.querySelectorAll('.works li').length === 2)
    ok('복제와 삭제', true)
    await p.click('.works li:has-text("복사본") .open'); await settle(p)
    ok('복제본 내용이 원래 작업과 같다', diff(a, await pixels(p)).max === 0)
    clean(p, '저장')
  },

  async 주소() {
    const p = await open()
    const body = await makePhoto(p, 200, 200), asked = []
    const cors = { 'access-control-allow-origin': '*' }
    await p.context().route(/example\.com|wsrv\.nl/, (r) => {
      const u = r.request().url(); asked.push(u)
      if (u.includes('//ok.example.com') || (u.includes('wsrv.nl') && !u.includes('none'))) return r.fulfill({ body, contentType: 'image/jpeg', headers: cors })
      return u.includes('wsrv') ? r.fulfill({ status: 404, headers: cors }) : r.abort()
    })
    await tab(p, '사진')
    const put = async (u) => { asked.length = 0; await p.fill('[aria-label="이미지 주소"]', u); await p.click('.url button'); await p.waitForSelector('.url button:text-is("넣기")'); await settle(p) }
    const h = () => p.evaluate(() => document.querySelector('.photo')?.style.height)
    await put('https://ok.example.com/a.jpg')
    ok('이미지 주소: 직접 받으면 중계를 쓰지 않는다', (await h()) === '380px' && asked.length === 1, asked.join())
    await p.click('button:text-is("사진 빼기")'); await settle(p)
    await put('https://blocked.example.com/a.jpg')
    ok('이미지 주소: 막힌 곳은 중계로 받는다', (await h()) === '380px' && asked.at(-1) === 'https://wsrv.nl/?url=' + encodeURIComponent('https://blocked.example.com/a.jpg'), asked.join())
    await p.click('button:text-is("사진 빼기")'); await settle(p)
    await put('https://none.example.com/a.jpg')
    ok('이미지 주소: 못 받으면 알려 준다', (await p.textContent('.toast')).includes('받지 못했습니다') && !(await h()))
    await put('그냥 글자')
    ok('이미지 주소가 아니면 요청하지 않는다', asked.length === 0)
  },

  async 모바일() {
    const p = await open({ viewport: { width: 375, height: 720 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
    await addPhoto(p)
    ok('가로로 넘치지 않는다', await p.evaluate(() => document.documentElement.scrollWidth <= 375 && [...document.querySelectorAll('.top *, nav *')].every((e) => e.getBoundingClientRect().right <= 376)))
    const s = await p.locator('.stage').boundingBox(), n = await p.locator('nav').boundingBox()
    ok('위는 결과물, 아래는 탭', s.y < n.y && s.height > 250)
    for (const t of ['사진', '사이버 풍화', '레이아웃', '글자']) { await p.tap(`nav button:text-is("${t}")`); ok(`${t} 탭 폭`, await p.evaluate(() => { const e = document.querySelector('.panel'); return e.scrollWidth <= e.clientWidth })) }
    const w0 = (await p.locator('.sheet').boundingBox()).width
    if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, 'mobile0.png') })
    await p.locator('.ProseMirror').first().tap()
    await p.keyboard.insertText('폰에서'); await settle(p)
    ok('폰에서 직접 편집', (await lines(p)).join().includes('폰에서'))
    ok('편집할 때 폭에 맞춰 커진다', (await p.locator('.sheet').boundingBox()).width > w0 * 1.2)
    const seen = () => p.evaluate(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(), b = document.querySelector('.scroll').getBoundingClientRect(); return r.height > 0 && r.top >= b.top && r.bottom <= b.bottom })
    ok('커서가 보이는 곳에 있다', await seen())
    await p.keyboard.press('Control+End'); for (let i = 0; i < 12; i++) { await p.keyboard.press('Enter'); await p.keyboard.insertText('줄') }
    await settle(p)
    ok('길게 써도 커서를 따라간다', await seen())
    if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, 'mobile.png') })
    await p.tap('button:text-is("결과 보기")')
    await p.tap('nav button:text-is("레이아웃")')
    await p.evaluate(() => scrollTo(0, 400)); await p.waitForTimeout(150)
    const f = await p.evaluate(() => [scrollY, document.querySelector('.stage').getBoundingClientRect().top, document.querySelector('nav').getBoundingClientRect().top - document.querySelector('.stage').getBoundingClientRect().bottom])
    ok('설정을 내려도 결과물과 탭은 고정', f[0] > 100 && f[1] === 48 && Math.abs(f[2]) < 1, f.join())
    if (process.env.SHOT) await p.screenshot({ path: path.join(process.env.SHOT, 'mobile2.png') })
    ok('누르는 버튼이 충분히 크다', await p.evaluate(() => [...document.querySelectorAll('.panel button, nav button, .top > button')].filter((b) => b.offsetHeight).every((b) => b.offsetHeight >= 36)))
    clean(p, '모바일')
  },
}

const only = process.argv.slice(2)
await Promise.all(Object.entries(groups).filter(([n]) => !only.length || only.includes(n)).map(async ([n, f]) => { try { await f() } catch (e) { ok(`${n} 시험이 끝까지 돌지 못함`, false, e.message.split('\n').slice(0, 4).join(' ')) } }))
await browser.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${pass}개 통과, ${fail}개 실패`)
await server?.close()
process.exit(fail ? 1 : 0)
