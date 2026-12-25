const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:5174';

// A section rests on its top edge, except one that marks a block with data-settle-focus:
// that block rests whole and centred under the nav, or just below it when it is taller.
// Returns how far the page still is from that point.
const offRest = (section) => section.evaluate((e) => {
  const top = (e.parentElement.classList.contains('pin-spacer') ? e.parentElement : e).getBoundingClientRect().top;
  const focus = e.querySelector('[data-settle-focus]')?.getBoundingClientRect();
  if (!focus) return top;
  const room = innerHeight - 92 - 20;
  return Math.max(top, focus.top - 92 - Math.max(0, (room - focus.height) / 2));
});
const still = (page) => page.waitForFunction(() => new Promise((done) => {
  const y = scrollY;
  setTimeout(() => done(y === scrollY), 300);
}));

(async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  try {
    for (const width of [1440, 375]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 500, isMobile: width < 500 });
      await page.goto(`${base}/`);
      await page.waitForTimeout(4000);
      await page.locator('#pricing').evaluate(e => scrollTo(0, scrollY + e.getBoundingClientRect().top));
      await page.waitForTimeout(1800);
      await page.locator('#pricing [role="radio"]', { hasText: 'Monthly' }).evaluate(button => button.click());
      assert.match(await page.locator('#pricing').innerText(), /\$0/);
      // The digits live in a shadow root and roll into place, so read the settled accessible text.
      let price = '';
      for (let i = 0; i < 25 && !price.includes('$2.99permonth'); i++) {
        await page.waitForTimeout(200);
        price = (await page.locator('.pricing-plan-premium .plan-price').ariaSnapshot()).replaceAll(' ', '');
      }
      assert.match(price, /\$2\.99permonth/);
      assert.equal(await page.locator('.community-particles i').count(), 56);
      for (const hash of ['#system', '#app', '#pricing', '#top']) {
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(1800);
        await page.locator(`.footer-nav a[href="${hash}"]`).click();
        await page.waitForTimeout(1600);
        await still(page);
        const off = await offRest(page.locator(hash));
        assert.ok(Math.abs(off) < 3, `${width} ${hash} lands exactly at its resting point: ${off}`);
      }
      await page.locator('.hero-actions a').first().click();
      await page.waitForTimeout(200);
      await page.keyboard.press('Home');
      await page.waitForTimeout(1700);
      assert.ok(await page.evaluate(() => scrollY < 3), 'keyboard interrupts anchor glide');
      await page.locator('#pricing').evaluate(e => scrollTo(0, scrollY + e.getBoundingClientRect().top));
      await page.waitForTimeout(1800);
      assert.equal(await page.locator('.pricing-plan').first().evaluate(e => getComputedStyle(e).opacity), '1');
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(1800);
      assert.equal(await page.locator('.pricing-plan').first().evaluate(e => getComputedStyle(e).opacity), '0', 'text conceals after leaving section');
      await page.locator('#pricing').evaluate(e => scrollTo(0, scrollY + e.getBoundingClientRect().top));
      await page.waitForTimeout(1800);
      assert.equal(await page.locator('.pricing-plan').first().evaluate(e => getComputedStyle(e).opacity), '1', 'text replays on return');
      // The magnet waits for the wheel to rest, and leaves touch scrolling alone.
      for (const sign of width > 500 ? [-1, 1] : []) {
        const pricing = page.locator('#pricing');
        await page.evaluate(by => scrollBy(0, by), await offRest(pricing) + sign * 60);
        await page.mouse.move(width / 2, 450);
        await page.mouse.wheel(0, sign * 24);
        await page.waitForTimeout(2300);
        const settled = await offRest(pricing);
        assert.ok(Math.abs(settled) < 3, `${width} soft magnet reaches the resting point: ${settled}`);
        await page.mouse.wheel(0, sign * 700);
        await page.waitForTimeout(2300);
        const continued = await offRest(pricing);
        assert.ok(Math.abs(continued) > 400, `${width} continued input escapes magnet: ${continued}`);
      }
      await page.locator('.community-scene').evaluate(e => scrollTo(0, scrollY + e.getBoundingClientRect().top - innerHeight * .35));
      await page.waitForTimeout(900);
      assert.ok(Number(await page.locator('.community-reveal').evaluate(e => getComputedStyle(e).opacity)) > .9, `${width} heading is present before section reaches top`);
      for (const progress of [0, .5, .95]) {
        await page.locator('.community-scene').evaluate((e, progress) => scrollTo(0, scrollY + e.getBoundingClientRect().top + progress * (e.offsetHeight - innerHeight)), progress);
        await page.waitForTimeout(1800);
        const videos = await page.locator('.community-stream-tile').evaluateAll(tiles => tiles.map(tile => {
          const rect = tile.getBoundingClientRect();
          const visibleHeight = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
          const visibleWidth = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
          const player = tile.querySelector('video');
          return { visible: visibleHeight >= Math.min(32, rect.height * .08) && visibleWidth >= Math.min(24, rect.width * .08), paused: player.paused, ready: player.readyState, src: player.currentSrc };
        }));
        assert.ok(videos.filter(video => video.visible).length >= 4, `${width} multiple video rows visible`);
        videos.forEach(video => assert.equal(video.paused, !video.visible, `${width} playback matches visibility at ${progress}: ${video.src} ready=${video.ready}`));
      }
      console.log(`${width}: anchors, input interruption, repeat reveals, escapable magnets, early heading and all visible videos PASS`);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
