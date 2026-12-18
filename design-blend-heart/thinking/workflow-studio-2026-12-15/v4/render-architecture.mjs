// Render the editable SVG using an existing local Playwright package and Chrome.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const { chromium } = require(process.argv[2] ? resolve(process.argv[2]) : 'playwright')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 2200, height: 1340 }, deviceScaleFactor: 2 })
  await page.goto(new URL('../architecture.svg', import.meta.url).href)
  await page.evaluate(() => document.fonts.ready)
  if (await page.locator('parsererror').count()) throw Error('SVG could not be parsed')
  const overflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.acard text'))
      .filter((el) => {
        const text = el.getBBox(),
          card = el.closest('.acard').querySelector('.card-frame').getBBox()
        return (
          text.x < card.x ||
          text.x + text.width > card.x + card.width + 1 ||
          (!el.classList.contains('state-label') &&
            (text.y < card.y || text.y + text.height > card.y + card.height + 1))
        )
      })
      .map((el) => el.textContent),
  )
  if (overflow.length) throw Error('Text outside a module ' + overflow.join(', '))
  await page
    .locator('svg')
    .screenshot({ path: fileURLToPath(new URL('../architecture.png', import.meta.url)) })
  console.log('Architecture rendered · 4400 × 2680 PNG · text bounds verified')
} finally {
  await browser.close()
}
