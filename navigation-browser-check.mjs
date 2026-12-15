// Multi-page structure, navigation, and the Pulse guarantees that depend on it.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.env.REPLAY_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_BUNDLED === '1' ? {} : { channel: 'chrome' }), headless: true });
const routes = [
  ['#replay', 'One seat left', '01 Replay'], ['#journey', 'User journey', '02 User Journey'],
  ['#qualification', 'Who can still qualify?', '03 Qualification'], ['#intelligence', 'Three fans, one match', '04 Fan Views'],
  ['#lab', 'Scenario lab', '05 Scenario Lab'], ['#architecture', 'Intelligence architecture', '06 How It Works'],
  ['#ball-71', 'One ball apart', '03 Qualification'], ['#ball-72', 'One ball apart', '03 Qualification'],
  ['#endings', 'Two endings', '05 Scenario Lab'], ['#solution', 'Intelligence architecture', '06 How It Works'],
];

async function check(label, run) {
  try { await run(); console.log(`PASS ${label}`); } catch (error) { console.error(`FAIL ${label}`); throw error; }
}
async function withPage(options, run) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => { if (new URL(request.url()).origin === new URL(url).origin) errors.push(request.url()); });
  try { await run(page); assert.deepEqual(errors, [], 'No application exceptions or failed same-origin requests'); }
  finally { await page.close(); }
}
const current = page => page.locator('.section-strip [aria-current="page"]').innerText();
const box = (page, selector) => page.locator(selector).evaluate(el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
const turn = async page => {
  await page.getByRole('button', { name: 'Cheer', exact: true }).click();
  await page.locator('#next').click();
  await page.locator('#next').click();
  await page.getByRole('heading', { name: 'Bangladesh can still win the match.' }).waitFor();
};

try {
  await check('every route loads directly, survives refresh and marks its section', async () => {
    await withPage({ viewport: { width: 1366, height: 768 } }, async page => {
      for (const [hash, title, section] of routes) {
        await page.goto(url + '/' + hash);
        await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
        assert.equal((await current(page)).replace(/\s+/g, ' ').toLowerCase(), section.toLowerCase(), hash);
        if (hash !== '#replay') assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1', `${hash} focuses its heading`);
        await page.reload();
        await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
      }
    });
  });

  await check('section links, browser back and forward', async () => {
    await withPage({ viewport: { width: 1366, height: 768 } }, async page => {
      await page.goto(url);
      assert.equal(await page.locator('.section-strip a').count(), 6);
      for (const [hash, title] of routes.slice(1, 6)) {
        await page.locator(`.section-strip a[href="${hash}"]`).click();
        await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
      }
      for (const [, title] of routes.slice(1, 5).reverse()) {
        await page.goBack();
        await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
      }
      await page.goForward();
      await page.getByRole('heading', { level: 1, name: routes[2][1], exact: true }).waitFor();
      await page.locator('.next-section').click();
      await page.getByRole('heading', { level: 1, name: routes[3][1], exact: true }).waitFor();
    });
  });

  await check('compact Contents menu keeps masthead geometry, opens on demand and closes like Pulse', async () => {
    for (const viewport of [{ width: 320, height: 568 }, { width: 667, height: 375 }]) {
      await withPage({ viewport, reducedMotion: 'reduce' }, async page => {
        await page.goto(url);
        assert.equal(await page.locator('.section-strip').isVisible(), false);
        const mast = await box(page, '.masthead');
        const indicator = await box(page, '.pulse-indicator');
        const trigger = page.getByRole('button', { name: /Contents/ });
        assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
        await trigger.click();
        const panel = page.locator('#contents-panel');
        await panel.waitFor();
        assert.equal(await panel.locator('a').count(), 6);
        assert.equal(await panel.locator('a').nth(1).getAttribute('href'), '#journey');
        assert.deepEqual([await box(page, '.masthead'), await box(page, '.pulse-indicator')], [mast, indicator]);
        const rect = await panel.boundingBox();
        assert.ok(rect.x >= 0 && rect.x + rect.width <= viewport.width && rect.y + rect.height <= viewport.height, JSON.stringify(rect));
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-current')), 'page', 'Focus starts on the current section');
        // Opening Pulse closes Contents (one floating panel at a time).
        await page.locator('.pulse-indicator').click();
        await panel.waitFor({ state: 'detached' });
        await page.locator('.pulse-popover').waitFor();
        await trigger.click();
        await page.locator('.pulse-popover').waitFor({ state: 'detached' });
        await page.keyboard.press('Escape');
        await panel.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => document.activeElement.classList.contains('contents-trigger')), true);
        await trigger.click();
        await page.locator('#contents-panel a[href="#lab"]').click();
        await page.getByRole('heading', { level: 1, name: 'Scenario lab' }).waitFor();
        assert.equal(await page.locator('#contents-panel').count(), 0);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      });
    }
  });

  await check('unread badge and incoming updates never move the page; answers persist across updates', async () => {
    await withPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }, async page => {
      await page.goto(url);
      await page.getByRole('button', { name: 'Cheer', exact: true }).click();
      const tracked = ['.masthead', '.pulse-indicator', '#cover-title', '.seat img'];
      const before = await Promise.all(tracked.map(s => box(page, s)));
      await page.locator('#next').click();
      await page.locator('.pulse-indicator-count').waitFor();
      const badge = await page.locator('.pulse-indicator-count').evaluate(el => {
        const style = getComputedStyle(el);
        return { position: style.position, bg: style.backgroundColor, color: style.color, text: el.textContent };
      });
      assert.equal(badge.position, 'absolute');
      assert.notEqual(badge.bg, badge.color, 'Badge text is visible against its fill');
      assert.equal(badge.text, '1');
      const withBadge = await Promise.all(tracked.map(s => box(page, s)));
      assert.deepEqual(withBadge.slice(0, 2), before.slice(0, 2), 'Badge leaves the masthead and indicator untouched');
      // Control: the same moment with updates muted. Any difference would be caused by Pulse.
      const control = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
      await control.goto(url);
      await control.locator('.pulse-indicator').click();
      await control.getByRole('checkbox', { name: 'Show proactive updates' }).uncheck();
      await control.keyboard.press('Escape');
      await control.getByRole('button', { name: 'Cheer', exact: true }).click();
      await control.locator('#next').click();
      assert.equal(await control.locator('.pulse-indicator-count').count(), 0);
      assert.deepEqual(await Promise.all(tracked.map(s => box(control, s))), withBadge, 'Alert state causes zero layout difference');
      await control.close();
      await page.locator('.pulse-indicator').click();
      await page.locator('.pulse-popover').getByRole('button', { name: 'What is net run rate?' }).click();
      const answer = page.locator('.pulse-popover-answer');
      await answer.waitFor();
      assert.match(await answer.innerText(), /two points/);
      assert.equal(await page.locator('.pulse-indicator-count').count(), 0, 'Opening Pulse marks updates read');
    });
    // Updates arriving on their own (timed replay) while Pulse is open update it in place.
    await withPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }, async page => {
      await page.clock.install();
      await page.goto(url);
      await page.getByText('Timed replay', { exact: true }).click();
      await page.getByLabel('Time between events').selectOption('500');
      await page.getByRole('button', { name: 'Play timed replay' }).click();
      await page.clock.runFor(4000);
      await page.locator('.pulse-indicator').click();
      await page.locator('.pulse-popover').getByRole('button', { name: 'What is net run rate?' }).click();
      const answer = page.locator('.pulse-popover-answer');
      await answer.waitFor();
      const firstCheckpoint = await page.locator('#match').getAttribute('data-checkpoint');
      for (let i = 0; i < 12; i++) await page.clock.runFor(700);
      assert.notEqual(await page.locator('#match').getAttribute('data-checkpoint'), firstCheckpoint, 'Replay kept running');
      assert.equal(await page.locator('.pulse-popover').count(), 1, 'Updates never close Pulse');
      assert.match(await answer.innerText(), /two points/, "Updates never wipe the fan's answer");
      assert.ok(await page.locator('.pulse-popover').evaluate(el => el.contains(document.activeElement)), 'Focus stays in Pulse');
    });
  });

  await check('the Pulse answer survives a route change; the badge area opens Pulse at 280px', async () => {
    await withPage({ viewport: { width: 280, height: 653 }, reducedMotion: 'reduce', hasTouch: true }, async page => {
      await page.goto(url);
      await page.getByRole('button', { name: 'Cheer', exact: true }).click();
      await page.locator('#next').click();
      const badge = await page.locator('.pulse-indicator-count').boundingBox();
      await page.touchscreen.tap(badge.x + badge.width / 2, badge.y + badge.height / 2);
      await page.locator('.pulse-popover').waitFor();
      assert.equal(await page.locator('#contents-panel').count(), 0, 'Tapping the badge opens Pulse, not Contents');
      await page.locator('.pulse-popover').getByRole('button', { name: 'What is net run rate?' }).click();
      await page.locator('.pulse-popover-answer').waitFor();
      await page.keyboard.press('Escape');
      await page.evaluate(() => { location.hash = '#qualification'; });
      await page.getByRole('heading', { level: 1, name: 'Who can still qualify?' }).waitFor();
      await page.locator('.pulse-indicator').click();
      assert.match(await page.locator('.pulse-popover-answer').innerText(), /two points/, 'Answer kept across routes');
      await page.keyboard.press('Escape');
      // Phone-width lab: the two-button winner choice stays usable (no select replaces it).
      await page.evaluate(() => { location.hash = '#lab'; });
      await page.getByRole('heading', { level: 1, name: 'Scenario lab' }).waitFor();
      const afghanistan = page.getByRole('button', { name: 'Afghanistan', exact: true });
      assert.ok((await afghanistan.boundingBox())?.height >= 44, 'Winner buttons are visible at 280px');
      await afghanistan.click();
      assert.match(await page.locator('.lab-result').innerText(), /Afghanistan take the seat/);
      assert.equal(await page.locator('.checkpoint-select').first().isVisible(), true, 'Start picker uses the compact select');
    });
  });

  await check('hypotheticals never touch the replay or update history', async () => {
    await withPage({ viewport: { width: 1366, height: 768 } }, async page => {
      await page.goto(url);
      await turn(page);
      const score = await page.locator('#match').innerText();
      await page.locator('.pulse-indicator').click();
      const history = await page.locator('.pulse-history li').allInnerTexts();
      await page.keyboard.press('Escape');
      await page.locator('.section-strip a[href="#lab"]').click();
      await page.getByRole('heading', { level: 1, name: 'Scenario lab' }).waitFor();
      assert.match(await page.locator('.hypothetical-banner').innerText(), /hypothetical/i);
      const result = page.locator('.lab-result');
      assert.match(await result.innerText(), /Bangladesh take the seat/);
      await page.getByLabel('Winning ball').fill('74');
      assert.match(await result.innerText(), /Australia take the seat/);
      await page.getByLabel('Winning ball').fill('200');
      assert.equal(await page.getByLabel('Winning ball').getAttribute('aria-invalid'), 'true');
      assert.match(await page.locator('.lab-error').innerText(), /between ball 58/);
      await page.getByLabel('Winning total').fill('');
      assert.match(await result.innerText(), /Adjust the highlighted values/);
      await page.getByLabel('Winning total').fill('116');
      await page.getByLabel('Winning ball').fill('73');
      for (const bad of ['', '1.5']) {
        await page.getByLabel('Target', { exact: true }).fill(bad);
        assert.equal(await page.getByLabel('Target', { exact: true }).getAttribute('aria-invalid'), 'true', `Target "${bad}" is flagged`);
        assert.match(await result.innerText(), /Adjust the highlighted values/, `Target "${bad}" never falls back to a default`);
      }
      await page.getByLabel('Target', { exact: true }).fill('116');
      assert.match(await result.innerText(), /Bangladesh take the seat/);
      await page.getByRole('button', { name: 'Afghanistan', exact: true }).click();
      assert.match(await result.innerText(), /Afghanistan take the seat/);
      await page.goBack();
      await page.getByRole('heading', { level: 1, name: 'One seat left' }).waitFor();
      assert.equal(await page.locator('#match').innerText(), score);
      await page.locator('.pulse-indicator').click();
      assert.deepEqual(await page.locator('.pulse-history li').allInnerTexts(), history);
    });
  });

  await check('explorer pages keep the result behind a spoiler guard until it is reached', async () => {
    await withPage({ viewport: { width: 1366, height: 768 } }, async page => {
      await page.goto(url + '/#intelligence');
      await page.getByRole('button', { name: 'Final result' }).click();
      assert.match(await page.locator('.spoiler-guard').innerText(), /how the match ended/i);
      assert.doesNotMatch(await page.locator('main').innerText(), /won by|105\/10/);
      await page.getByRole('button', { name: 'Reveal the result' }).click();
      assert.match(await page.locator('.shared-facts').innerText(), /Afghanistan won by 8 runs/);
      await page.getByRole('button', { name: 'Ball 72 · Route closes' }).click();
      const facts = await page.locator('.shared-facts').innerText();
      assert.match(facts, /82\/7/);
      assert.equal(await page.locator('.fan-view').count(), 3);
      await page.goto(url + '/#qualification');
      await page.getByRole('button', { name: 'Ball 71 · Last open route' }).click();
      assert.deepEqual((await page.locator('.verdicts h2').allInnerTexts()).map(t => t.toLowerCase()), ['yes', 'yes']);
      await page.getByRole('button', { name: 'Ball 72 · Route closes' }).click();
      assert.deepEqual((await page.locator('.verdicts h2').allInnerTexts()).map(t => t.toLowerCase()), ['yes', 'no']);
    });
  });

  await check('architecture page degrades gracefully without the standalone service', async () => {
    await withPage({ viewport: { width: 390, height: 844 } }, async page => {
      await page.route(/:8000\//, route => route.abort());
      await page.goto(url + '/#architecture');
      assert.equal(await page.locator('.flow li').count(), 9);
      assert.equal(await page.locator('a[href$="/docs"]').count(), 0, 'No dead Swagger link before the service answers');
      assert.match(await page.locator('#fastapi-title').locator('..').innerText(), /\/docs/);
      await page.getByRole('button', { name: 'Check the service' }).click();
      await page.getByText(/not reachable/).waitFor();
      // A service that answers with something unexpected must not take the page down.
      await page.unroute(/:8000\//);
      await page.route(/:8000\/health/, route => route.fulfill({ json: { status: 'ok' } }));
      await page.route(/:8000\/metrics/, route => route.fulfill({ json: {} }));
      await page.getByRole('button', { name: 'Check the service' }).click();
      await page.getByText(/not with this programme/).waitFor();
      assert.equal(await page.getByRole('heading', { level: 1, name: 'Intelligence architecture' }).count(), 1);
      assert.match(await page.locator('.cost-fields').locator('..').innerText(), /estimate, not a measurement/i);
    });
  });

  await check('demo cycle: red and orange every 5 seconds, different content, never a real notification', async () => {
    await withPage({ viewport: { width: 390, height: 844 } }, async page => {
      await page.clock.install();
      await page.goto(url);
      const indicator = page.locator('.pulse-indicator');
      const tracked = ['.masthead', '.pulse-indicator', '#cover-title', '.seat img', '#moment h2'];
      const geometry = await Promise.all(tracked.map(s => box(page, s)));
      assert.equal(await indicator.getAttribute('data-pulse-state'), 'monitoring', 'The real state is unchanged');
      assert.equal(await indicator.getAttribute('data-pulse-display'), 'alert', 'Starts red');
      await page.clock.runFor(5000);
      assert.equal(await indicator.getAttribute('data-pulse-display'), 'scheduled', 'Orange after 5 seconds');
      await page.clock.runFor(5000);
      assert.equal(await indicator.getAttribute('data-pulse-display'), 'alert', 'Red again after 10 seconds');
      assert.deepEqual(await Promise.all(tracked.map(s => box(page, s))), geometry, 'Colour changes never move the page');
      assert.equal(await page.locator('.pulse-indicator-count').count(), 0, 'No unread count from the demo');
      assert.equal((await page.locator('.pulse-status').textContent()).trim(), '', 'No screen-reader announcement');
      assert.equal(await page.locator('.pulse-popover').count(), 0, 'The demo never opens Pulse');

      await indicator.click();
      const demo = page.locator('[data-pulse-demo]');
      const red = await demo.innerText();
      assert.match(red, /Demo · Red/i);
      await page.clock.runFor(5000);
      assert.equal(await demo.getAttribute('data-pulse-demo'), 'scheduled');
      const orange = await demo.innerText();
      assert.match(orange, /Demo · Orange/i);
      assert.notEqual(orange, red, 'Red and orange carry different content');
      assert.match(orange, /one semifinal place left/i, 'Orange shows the real pre-match briefing');
      assert.doesNotMatch(red + orange, /105|won by|South Africa|ball 72/i, 'Demo content never spoils the match');
      assert.equal(await page.locator('.pulse-history li').count(), 0, 'The demo never enters update history');

      await page.getByRole('checkbox', { name: /Demo colours/ }).uncheck();
      assert.equal(await indicator.getAttribute('data-pulse-display'), 'monitoring');
      assert.equal(await demo.count(), 0);
      await page.getByRole('checkbox', { name: /Demo colours/ }).check();
      await page.keyboard.press('Escape');

      // A real update takes over from the demo.
      await page.getByRole('button', { name: 'Cheer', exact: true }).click();
      await page.locator('#next').click();
      assert.equal(await indicator.getAttribute('data-pulse-state'), 'alert');
      assert.equal(await indicator.getAttribute('data-pulse-display'), 'alert');
      await page.clock.runFor(5000);
      assert.equal(await indicator.getAttribute('data-pulse-display'), 'alert', 'No cycling while a real update is active');
    });
  });

  await check('reduced motion stops the indicator trace', async () => {
    await withPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' }, async page => {
      await page.goto(url);
      await turn(page);
      assert.equal(await page.locator('.pulse-wave polyline').first().evaluate(el => getComputedStyle(el).animationName), 'none');
    });
  });
} finally {
  await browser.close();
}
