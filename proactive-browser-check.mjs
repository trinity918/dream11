import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.env.REPLAY_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_BUNDLED === '1' ? {} : { channel: 'chrome' }),
  headless: true,
});
const endpoint = '**/api/insights';

// ── Shared locators ────────────────────────────────────────────────────────────
const status    = page => page.locator('.pulse-status');
const cue       = page => page.locator('.pulse-kicker .pulse-cue');
const following = page => page.getByLabel('Following');
const indicator = page => page.locator('.pulse-indicator');

// Open the PulsePopover via the masthead indicator button, then return the popover.
async function openPulse(page) {
  const btn = indicator(page);
  if (await btn.getAttribute('aria-expanded') !== 'true') await btn.click();
  await page.locator('.pulse-popover').waitFor({ state: 'visible' });
  return page.locator('.pulse-popover');
}

// Close the PulsePopover.
async function closePulse(page) {
  const btn = indicator(page);
  if (await btn.getAttribute('aria-expanded') === 'true') {
    await page.locator('.pulse-popover .pulse-popover-dismiss').click();
  }
  await page.locator('.pulse-popover').waitFor({ state: 'hidden' });
}

// ── Helpers ────────────────────────────────────────────────────────────────────
async function check(label, run) {
  try {
    await run();
    console.log(`PASS ${label}`);
  } catch (error) {
    console.error(`FAIL ${label}`);
    throw error;
  }
}

async function withPage(options, run) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await run(page);
    assert.deepEqual(errors, [], 'No application exceptions');
  } finally {
    await page.close();
  }
}

async function goToBall71(page, team) {
  await page.goto(url);
  await following(page).selectOption(team);
  await page.evaluate(() => { window.location.hash = '#ball-71'; });
  await page.getByRole('heading', { name: 'The route is still open.' }).waitFor();
  assert.match(await page.locator('.ball-study .match').innerText(), /82\/7/);
  assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'), 'hidden');
}

async function playBall72(page) {
  await page.getByRole('link', { name: /Play the next ball/ }).click();
  await page.getByRole('heading', { name: 'The route is closed.' }).waitFor();
  assert.match(await page.locator('.ball-study .match').innerText(), /82\/7/);
  assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'), 'visible');
}

async function viewStoryTurn(page) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Cheer', exact: true }).click();
  await page.locator('#next').click();
  await page.locator('#next').click();
  await page.getByRole('heading', { name: 'Bangladesh can still win the match.' }).waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function openAtRain(page, team) {
  await page.goto(url);
  await following(page).selectOption(team);
  await page.getByRole('button', {name: 'Cheer', exact: true}).click();
  await page.locator('#next').click();
  await page.getByRole('heading', {name: 'Rain moves the target.'}).waitFor();
}

async function assertInViewport(page, selector, height) {
  const control = await page.locator(selector).boundingBox();
  assert.ok(control && control.y >= 0 && control.y + control.height <= height,
    `${selector} within ${height}px viewport: ${JSON.stringify(control)}`);
}

async function diagnostics(page) {
  await page.evaluate(() => { window.location.hash = '#solution'; });
  await page.getByRole('heading', {name: 'Intelligence architecture', exact: true}).waitFor();
  await page.getByText('Pulse diagnostics', {exact: true}).click();
  return page.locator('[data-pulse-metrics]');
}

async function stepClock(page, milliseconds, checkpoint) {
  await page.clock.runFor(milliseconds);
  await page.locator(`#match[data-checkpoint="${checkpoint}"]`).waitFor();
}

function turnGeometry(page) {
  return page.evaluate(() => Object.fromEntries(['.event', '.moment h2', '.seat-closed', '#next'].map(selector => {
    const {x, y, width, height} = document.querySelector(selector).getBoundingClientRect();
    return [selector, {x: x + scrollX, y: y + scrollY, width, height}];
  })));
}

// ── Tests ──────────────────────────────────────────────────────────────────────

try {
  await check('Pulse indicator is persistently visible and shows correct state before any notification', async () => {
    for (const viewport of [{width:320,height:568},{width:390,height:844},{width:1366,height:768}]) {
      await withPage({viewport, reducedMotion:'reduce'}, async page => {
        await page.goto(url);
        await page.locator('h2').waitFor();
        await page.evaluate(() => document.fonts.ready);

        // Indicator must be visible immediately on page load
        const btn = indicator(page);
        assert.ok(await btn.isVisible(), `${viewport.width}px: pulse-indicator not visible on load`);

        // Before any notification: state must be monitoring (green)
        assert.equal(await btn.getAttribute('data-pulse-state'), 'monitoring',
          `${viewport.width}px: expected monitoring state on load`);

        // Indicator must be within the viewport without scrolling
        const box = await btn.boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= viewport.height,
          `${viewport.width}px: indicator outside viewport: ${JSON.stringify(box)}`);

        // Popover is closed initially
        assert.equal(await btn.getAttribute('aria-expanded'), 'false',
          `${viewport.width}px: popover should be closed on load`);
        assert.equal(await page.locator('.pulse-popover').count(), 0);

        // Popover opens on click
        await btn.click();
        await page.locator('.pulse-popover').waitFor({state:'visible'});
        assert.equal(await btn.getAttribute('aria-expanded'), 'true');
        assert.equal(await page.locator('.pulse-popover').evaluate(el => getComputedStyle(el).position), 'fixed');
        assert.ok(await page.locator('.pulse-popover-arrow').isVisible());

        // Popover shows idle monitoring message and Still confused? prompt
        assert.match(await page.locator('.pulse-popover').innerText(), /Monitoring the match/i);
        assert.match(await page.locator('.pulse-popover').innerText(), /Still confused\?/);
        assert.match(await page.locator('.pulse-popover').innerText(), /Tell us what you want to know\./);

        // Close via Dismiss button
        await page.locator('.pulse-popover .pulse-popover-dismiss').click();
        await page.locator('.pulse-popover').waitFor({state:'hidden'});
        assert.equal(await btn.getAttribute('aria-expanded'), 'false');
      });
    }
  });

  await check('ball 71 to 72 delivers personalised Pulse without a prompt', async () => {
    for (const team of ['Australia', 'Bangladesh', 'Afghanistan']) {
      await withPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' }, async page => {
        const requests = [];
        page.on('request', request => { if (request.url().endsWith('/api/insights')) requests.push(request); });
        await goToBall71(page, team);

        // No notification yet — indicator shows monitoring state
        assert.equal(await indicator(page).getAttribute('data-pulse-state'),
          team === 'Afghanistan' ? 'monitoring' : 'monitoring');
        assert.equal(await cue(page).count(), 0);

        await playBall72(page);

        assert.equal(await status(page).getAttribute('aria-live'), 'polite');
        assert.equal(await status(page).getAttribute('aria-atomic'), 'true');

        if (team === 'Afghanistan') {
          // No notification for Afghanistan on route closure
          assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'monitoring');
          assert.equal(await cue(page).count(), 0);
          assert.equal((await status(page).textContent()).trim(), '');
          assert.equal(requests.length, 0);
          const metrics = await diagnostics(page);
          assert.match(await metrics.innerText(), /Delivered 0 \(0 event, 0 scheduled\)\. Suppressed 1/);
          assert.match(await page.getByRole('list', {name: 'Recent Pulse decisions'}).innerText(), /ball-72.*irrelevant-to-fan.*none/);
          return;
        }

        // Event notification fired — indicator must switch to alert (red)
        await cue(page).waitFor({ state: 'visible' });
        assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert',
          `${team}: expected alert state after ball-72`);
        assert.equal(await cue(page).evaluate(element => element.tabIndex), -1);
        assert.equal(await cue(page).evaluate(element => getComputedStyle(element).animationName), 'none');

        // Screen-reader status contains the notification text
        const announcement = await status(page).textContent();
        assert.match(announcement, team === 'Australia' ? /any Bangladesh win|Bangladesh win.*Australia/i : /your team can still win/i);
        if (team === 'Bangladesh') assert.match(announcement, /route.*closed/i);
        assert.match(announcement, /32 runs.*42 balls/i);
        assert.doesNotMatch(announcement, /105(?:\/10)?|won by|South Africa|semifinal on June/i);

        // Incoming event notification must NEVER auto-open the popover
        assert.equal(await indicator(page).getAttribute('aria-expanded'), 'false');
        assert.equal(await page.locator('.pulse-popover').count(), 0);

        // Open popover manually to verify notification content
        const panel = await openPulse(page);
        assert.match(await panel.innerText(), /32 runs.*42 balls/i);

        // History list inside panel contains the qualification update
        const history = panel.locator('.pulse-history li').filter({hasText: 'Qualification update'});
        assert.equal(await history.count(), 1);
        await closePulse(page);

        assert.equal(requests.length, 0);

        // Rewind: second visit to ball-72 is a duplicate — no new notification
        await page.getByRole('link', {name: /Rewind one ball/}).click();
        await page.getByRole('heading', {name: 'The route is still open.'}).waitFor();
        assert.equal(await cue(page).count(), 0);
        await playBall72(page);
        assert.equal(await status(page).locator('[data-delivery-id]').count(), 0);
        assert.equal(await page.locator('.pulse-cue[data-delivery-id]').count(), 0);
        assert.equal(requests.length, 0);
        const metrics = await diagnostics(page);
        assert.match(await metrics.innerText(), /Delivered 1 \(1 event, 0 scheduled\)\. Suppressed 1/);
        assert.match(await metrics.innerText(), /Endpoint requests 0\. OpenAI attempts 0/);
      });
    }
  });

  await check('the recorded result arrives once and the confirmed fixture appears on its own timed tick', async () => {
    await withPage({}, async page => {
      const requests = [];
      page.on('request', request => { if (request.url().endsWith('/api/insights')) requests.push(request); });
      await page.clock.install();
      await page.goto(url);
      await following(page).selectOption('Afghanistan');
      await page.getByRole('button', {name: 'Cheer', exact: true}).click();
      await page.locator('#next').click();
      await page.locator('#next').click();
      await page.locator('#next').click();
      await page.getByRole('button', {name: 'Cheer', exact: true}).click();
      await page.locator('#next').click();
      await page.locator('#match[data-checkpoint="result"]').waitFor();
      assert.match(await status(page).textContent(), /Afghanistan won by 8 runs/);
      assert.doesNotMatch(await status(page).textContent(), /South Africa/i);
      const finalScore = await page.locator('#match').innerText();

      // After result: indicator shows alert state
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert');

      await page.getByText('Timed replay', {exact: true}).click();
      await page.getByLabel('Time between events').selectOption('500');
      await page.getByRole('button', {name: 'Play timed replay'}).click();
      await stepClock(page, 500, 'result-clock');
      await stepClock(page, 500, 'fixture-confirmed');
      assert.doesNotMatch(await status(page).textContent(), /South Africa/i);
      await stepClock(page, 500, 'fixture-clock');
      assert.equal(await page.locator('#match').innerText(), finalScore);
      assert.equal(await page.locator('.moment').getAttribute('data-trigger-kind'), 'time');

      // Fixture notification: indicator shows scheduled (amber) state
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'scheduled');
      assert.match(await status(page).textContent(), /Afghanistan meet South Africa.*26 June.*Brian Lara Cricket Academy/);

      // Open panel and verify full history
      const panel = await openPulse(page);
      assert.equal(await panel.locator('.pulse-history li').filter({hasText: 'Qualification result'}).count(), 1);
      assert.equal(await panel.locator('.pulse-history li').filter({hasText: 'Upcoming fixture'}).count(), 1);
      await closePulse(page);

      assert.equal(requests.length, 0, 'Afghanistan\'s deterministic notices made no provider requests');
      const metrics = await diagnostics(page);
      assert.match(await metrics.innerText(), /Delivered 3 \(2 event, 1 scheduled\)/);
      const recent = await page.getByRole('list', {name: 'Recent Pulse decisions'}).innerText();
      assert.match(recent, /result-clock.*duplicate-notification.*none/);
      assert.match(recent, /fixture-clock.*delivered.*deterministic.*time/);
    });
  });

  await check('muting Pulse preserves turn geometry and replay history never shows a future or duplicate notice', async () => {
    await withPage({viewport: {width: 320, height: 568}}, async page => {
      await viewStoryTurn(page);
      await cue(page).waitFor({state: 'visible'});

      // Capture geometry before opening panel
      const fresh = await turnGeometry(page);

      // Indicator is alert (red) after qualification change
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert');

      // Open panel — history contains the qualification update
      const panel = await openPulse(page);
      const closure = panel.locator('.pulse-history li').filter({hasText: 'Qualification update'});
      assert.equal(await closure.count(), 1);

      // Mute updates via checkbox in panel
      const mute = page.getByRole('checkbox', {name: 'Show proactive updates'});
      await mute.uncheck();
      assert.equal(await cue(page).count(), 0);
      assert.equal(await status(page).locator('[data-delivery-id]').count(), 0);

      // Panel stays open; history still visible after muting
      assert.equal(await closure.count(), 1);

      // Close panel — turn geometry must be identical to before panel was opened
      await closePulse(page);
      assert.deepEqual(await turnGeometry(page), fresh);

      // Re-enable and navigate back/forward
      const panelRe = await openPulse(page);
      const muteRe = page.getByRole('checkbox', {name: 'Show proactive updates'});
      await muteRe.check();
      await closePulse(page);

      await page.locator('#back').click();
      const panelAfterBack = await openPulse(page);
      assert.equal(await panelAfterBack.locator('.pulse-history li').filter({hasText: 'Qualification update'}).count(), 0);
      await closePulse(page);

      await page.locator('#next').click();
      const panelAfterNext = await openPulse(page);
      assert.equal(await panelAfterNext.locator('.pulse-history li').filter({hasText: 'Qualification update'}).count(), 1);
      assert.equal(await status(page).locator('[data-delivery-id]').count(), 0);
      await closePulse(page);

      // Geometry still matches after all navigation
      assert.deepEqual(await turnGeometry(page), fresh);

      await page.locator('#restart').click();
      const panelAfterRestart = await openPulse(page);
      assert.equal(await panelAfterRestart.locator('.pulse-history li').count(), 0);
      await closePulse(page);
    });
  });

  await check('simulated clock, quiet single, semantic event, and redelivery each show the actual policy outcome', async () => {
    await withPage({viewport: {width: 1366, height: 768}, reducedMotion: 'reduce'}, async page => {
      const requests = [];
      await page.route(endpoint, async route => {
        requests.push(route.request().postDataJSON());
        await route.fulfill({json: {id: 'Australia:rain', outcome: 'fallback', reason: 'missing-key',
          cache: 'bypass', attempts: 0, completions: 0, latencyMs: 0}});
      });
      await page.clock.install();
      await page.goto(url);

      // Indicator visible and monitoring on load
      assert.ok(await indicator(page).isVisible());
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'monitoring');

      await page.getByText('Timed replay', {exact: true}).click();
      await page.getByLabel('Time between events').selectOption('500');
      await page.getByRole('button', {name: 'Play timed replay'}).click();
      await page.locator('#match[data-checkpoint="pre-match"]').waitFor();

      // Pre-match briefing — time-triggered, so indicator switches to scheduled
      assert.match(await status(page).textContent(), /one semifinal place left/i);
      assert.doesNotMatch(await status(page).textContent(), /\b\d+\/\d+\b|114|116|South Africa/i);
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'scheduled');

      await stepClock(page, 2700, 'chase-seed');
      await stepClock(page, 500, 'ball-58');
      await page.getByRole('button', {name: 'Cheer', exact: true}).click();
      await stepClock(page, 500, 'early-clock');
      const unchangedScore = await page.locator('#match').innerText();
      const focus = await page.locator(':focus').elementHandle();
      assert.match(unchangedScore, /77\/5/);
      assert.equal(await cue(page).count(), 0);
      await stepClock(page, 500, 'chase-clock');
      assert.equal(await page.locator('#match').innerText(), unchangedScore);
      assert.equal(await focus.evaluate(element => element === document.activeElement), true);
      assert.equal(await page.locator('.moment').getAttribute('data-trigger-kind'), 'time');
      assert.match(await status(page).textContent(), /77\/5/);
      assert.equal(requests.length, 0);

      await stepClock(page, 2700, 'ball-59');
      for (let ball = 60; ball <= 70; ball++) await stepClock(page, 500, `ball-${ball}`);
      await stepClock(page, 500, 'rain');

      // Rain revision — event-triggered OpenAI route, indicator switches to alert
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert');

      await stepClock(page, 500, 'cooldown-clock');
      await stepClock(page, 500, 'ball-71');
      assert.equal(await cue(page).count(), 0);
      assert.equal((await status(page).textContent()).trim(), '');
      assert.deepEqual(requests, [{checkpoint: 'rain', team: 'Australia'}]);

      const closureScore = await page.locator('#match strong').innerText();
      await stepClock(page, 500, 'ball-72');
      assert.match(closureScore, /82\/7/);
      assert.match(await page.locator('#match strong').innerText(), /82\/7/);
      assert.equal(await page.locator('.moment').getAttribute('data-trigger-kind'), 'event');
      assert.match(await status(page).textContent(), /any Bangladesh win/i);

      // ball-72 is an event trigger — indicator stays alert
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert');

      const closureAnnouncement = await status(page).locator('[data-delivery-id]').elementHandle();
      await page.getByRole('button', {name: 'Play timed replay'}).click();
      await stepClock(page, 500, 'duplicate-turn');
      assert.equal(await closureAnnouncement.evaluate(element => element.isConnected), true,
        'The duplicate did not replace or re-announce the existing status');
      assert.deepEqual(requests, [{checkpoint: 'rain', team: 'Australia'}]);

      const metrics = await diagnostics(page);
      const line = (await metrics.innerText()).replace(/\s+/g, ' ');
      assert.match(line, /Delivered 4 \(2 event, 2 scheduled\)/);
      assert.match(line, /Endpoint requests 1\. OpenAI attempts 0, completions 0/);
      const recent = await page.getByRole('list', {name: 'Recent Pulse decisions'}).innerText();
      assert.match(recent, /chase-clock.*delivered.*deterministic.*time/);
      assert.match(recent, /cooldown-clock.*cooldown.*none/);
      assert.match(recent, /ball-71.*no-semantic-change.*none/);
      assert.match(recent, /ball-72.*delivered.*deterministic.*event/);
      assert.match(recent, /duplicate-turn.*duplicate-event.*none/);
      console.log(`Timed trace with intercepted no-key response: ${line}`);
    });
  });

  await check('Pulse keeps existing compact actions visible and keyboard order intact', async () => {
    for (const [width, height] of [[320, 568], [667, 375], [1366, 768], [1440, 900]]) {
      await withPage({ viewport: { width, height }, reducedMotion: 'reduce' }, async page => {
        await viewStoryTurn(page);
        await cue(page).waitFor({ state: 'visible' });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.locator(':focus').innerText(), 'Bangladesh can still win the match.');

        // Indicator visible and in alert state
        assert.ok(await indicator(page).isVisible(), `${width}px: indicator not visible`);
        assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert',
          `${width}px: expected alert state at turn`);

        await assertInViewport(page, '#next', height);

        // Open and close popover — geometry must be identical before, DURING, and after open
        const beforeOpen = await turnGeometry(page);
        await indicator(page).click();
        await page.locator('.pulse-popover').waitFor({state:'visible'});
        assert.deepEqual(await turnGeometry(page), beforeOpen, `${width}px: popover must cause zero layout shift while open`);
        await page.locator('.pulse-popover .pulse-popover-dismiss').click();
        await page.locator('.pulse-popover').waitFor({state:'hidden'});
        assert.deepEqual(await turnGeometry(page), beforeOpen, `${width}px: geometry unchanged after closing popover`);
        await assertInViewport(page, '#next', height);

        // Keyboard order from the indicator: section navigation, then #next → #back
        assert.equal(await page.locator('.pulse-popover').count(), 0, 'Pulse is closed before tabbing on');
        const wide = await page.locator('.section-strip').isVisible();
        const stops = [];
        await page.keyboard.press('Tab');
        while (stops.length < 8 && await page.locator(':focus').evaluate(el => Boolean(el.closest('.masthead, .section-strip')))) {
          stops.push(await page.locator(':focus').evaluate(el => el.matches('.section-strip a') ? 'section'
            : el.matches('.contents-trigger') ? 'contents' : el.className));
          await page.keyboard.press('Tab');
        }
        assert.deepEqual(stops, wide ? Array(5).fill('section') : ['contents'], `${width}px: only section navigation sits between Pulse and the replay`);
        assert.equal(await page.locator(':focus').getAttribute('id'), 'next');
        await page.keyboard.press('Tab');
        assert.equal(await page.locator(':focus').getAttribute('id'), 'back');
        await page.getByRole('link', { name: /Rewind one ball/ }).click();
        await page.getByRole('heading', { name: 'The route is still open.' }).waitFor();
        await assertInViewport(page, '.ball-study .primary', height);
        await playBall72(page);
        await assertInViewport(page, '.ball-study .primary', height);
      });
    }
  });

  await check('unavailable provider still delivers the rain explanation immediately', async () => {
    await withPage({}, async page => {
      if (process.env.QA_ALLOW_LIVE_INFERENCE !== '1') {
        await page.route(endpoint, route => route.fulfill({status: 503, json: {error: 'QA simulated provider outage'}}));
      }
      const pending = page.waitForResponse(response => response.url().endsWith('/api/insights'));
      await openAtRain(page, 'Australia');
      await cue(page).waitFor({state: 'visible'});

      // Indicator switches to alert on rain revision
      assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert');

      const text = await status(page).textContent();
      assert.match(text, /Target 114 in 19 overs/i);
      assert.match(text, /33 runs.*44 balls/i);
      assert.doesNotMatch(text, /82\/7|105\/10|South Africa/i);
      const response = await pending;
      assert.deepEqual(response.request().postDataJSON(), {checkpoint: 'rain', team: 'Australia'});
      if (process.env.QA_ALLOW_LIVE_INFERENCE === '1') {
        const body = await response.json();
        assert.equal(response.status(), 200);
        assert.ok(['verified', 'fallback'].includes(body.outcome));
        if (body.reason === 'missing-key') assert.deepEqual([body.attempts, body.completions, body.cache], [0, 0, 'bypass']);
        console.log(`Actual local rain API: ${JSON.stringify({http: response.status(), outcome: body.outcome, reason: body.reason,
          attempts: body.attempts, completions: body.completions, cache: body.cache})}`);
      } else {
        assert.equal(response.status(), 503);
        console.log('Rain enrichment: intercepted HTTP 503, deterministic fallback visible');
      }
    });
  });

  await check('late enrichment cannot reappear after a fan switch or restart', async () => {
    for (const nextAction of ['fan-switch', 'restart']) {
      await withPage({}, async page => {
        let accept;
        let release;
        const received = new Promise(resolve => { accept = resolve; });
        const unblock = new Promise(resolve => { release = resolve; });
        const lateCopy = 'QA late rain evidence for an abandoned Bangladesh viewpoint';
        await page.route(endpoint, async route => {
          accept(route.request().postDataJSON());
          await unblock;
          await route.fulfill({json: {id: 'Bangladesh:rain', outcome: 'verified', cache: 'miss',
            attempts: 1, completions: 1, latencyMs: 42, enriched: {text: lateCopy, addedText: lateCopy, addedFact: 'quota'}}});
        });
        const pending = page.waitForResponse(response => response.url().endsWith('/api/insights'));
        try {
          await openAtRain(page, 'Bangladesh');
          assert.deepEqual(await received, {team: 'Bangladesh', checkpoint: 'rain'});
          await cue(page).waitFor({state: 'visible'});
          if (nextAction === 'fan-switch') {
            await following(page).selectOption('Afghanistan');
            assert.equal(await following(page).inputValue(), 'Afghanistan');
          } else {
            await page.locator('#restart').click();
            await page.getByRole('heading', {name: 'Who should I cheer for?'}).waitFor();
          }
        } finally {
          release();
        }
        await (await pending).finished();

        // Open panel and confirm the stale late copy is NOT present
        const panel = await openPulse(page);
        assert.equal(await page.getByText(lateCopy, {exact: true}).count(), 0);
        assert.doesNotMatch(await panel.innerText(), /abandoned Bangladesh viewpoint|33 runs.*Bangladesh/i);
        await closePulse(page);

        assert.doesNotMatch(await status(page).textContent(), /abandoned Bangladesh viewpoint|33 runs.*Bangladesh/i);
        if (nextAction === 'restart') assert.equal(await cue(page).count(), 0);
        const metrics = await diagnostics(page);
        const line = (await metrics.innerText()).replace(/\s+/g, ' ');
        assert.match(line, /stale replies 1/);
        assert.match(await page.getByRole('list', {name: 'Recent Pulse decisions'}).innerText(), /reply discarded after navigation/);
      });
    }
  });

  await check('Pulse popover supports Escape, outside-click, Q&A grounding, viewport bounds and never auto-opens', async () => {
    for (const viewport of [{width:280,height:653},{width:320,height:568},{width:390,height:844},{width:1366,height:768}]) {
      await withPage({ viewport, reducedMotion: 'reduce' }, async page => {
        await page.route('**/api/chat', async route => {
          const body = route.request().postDataJSON();
          assert.equal(body.context.id, 'rain');
          assert.equal(body.team, 'Australia');
          await route.fulfill({ json: { topic: 'How does timing matter?', source: 'AI-selected match facts' } });
        });
        await openAtRain(page, 'Australia');
        await cue(page).waitFor({ state: 'visible' });

        // Incoming rain notification updates indicator but never opens popover
        assert.equal(await indicator(page).getAttribute('data-pulse-state'), 'alert');
        assert.equal(await indicator(page).getAttribute('aria-expanded'), 'false');
        assert.equal(await page.locator('.pulse-popover').count(), 0);

        // Open via keyboard activation on indicator
        const beforeGeometry = await page.evaluate(() => {
          const mast = document.querySelector('.masthead').getBoundingClientRect();
          const h2 = document.querySelector('#moment h2').getBoundingClientRect();
          return { mast: [mast.x, mast.y, mast.width, mast.height], h2: [h2.x, h2.y, h2.width, h2.height] };
        });
        await indicator(page).focus();
        await page.keyboard.press('Enter');
        const pop = page.locator('.pulse-popover');
        await pop.waitFor({ state: 'visible' });
        assert.equal(await indicator(page).getAttribute('aria-expanded'), 'true');

        // Popover stays strictly inside viewport and causes zero layout shift
        const popBox = await pop.boundingBox();
        const indBox = await indicator(page).boundingBox();
        assert.ok(popBox && popBox.x >= 0 && popBox.x + popBox.width <= viewport.width,
          `${viewport.width}px: popover horizontally within viewport: ${JSON.stringify(popBox)}`);
        assert.ok(popBox.y >= indBox.y + indBox.height,
          `${viewport.width}px: popover anchored below indicator`);
        assert.ok(popBox.y + popBox.height <= viewport.height,
          `${viewport.width}px: popover vertically constrained to viewport: ${JSON.stringify(popBox)}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${viewport.width}px: no horizontal overflow with popover open`);
        assert.ok(await pop.locator('.pulse-popover-scroll').evaluate(el => el.scrollWidth <= el.clientWidth),
          `${viewport.width}px: no internal horizontal overflow inside popover`);

        const duringGeometry = await page.evaluate(() => {
          const mast = document.querySelector('.masthead').getBoundingClientRect();
          const h2 = document.querySelector('#moment h2').getBoundingClientRect();
          return { mast: [mast.x, mast.y, mast.width, mast.height], h2: [h2.x, h2.y, h2.width, h2.height] };
        });
        assert.deepEqual(duringGeometry, beforeGeometry, `${viewport.width}px: zero layout shift`);

        // Ask grounded question via Still confused?
        await pop.getByLabel('Tell us what you want to know.').fill('How did timing change?');
        await pop.getByRole('button', { name: 'Ask', exact: true }).click();
        const ans = pop.locator('.pulse-popover-answer');
        await ans.waitFor({ state: 'visible' });
        const ansText = await ans.innerText();
        assert.match(ansText, /ball 67|ball 71/i);
        assert.doesNotMatch(ansText, /105|won by|South Africa|route is closed/i);
        assert.deepEqual(await page.evaluate(() => {
          const mast = document.querySelector('.masthead').getBoundingClientRect();
          const h2 = document.querySelector('#moment h2').getBoundingClientRect();
          return { mast: [mast.x, mast.y, mast.width, mast.height], h2: [h2.x, h2.y, h2.width, h2.height] };
        }), beforeGeometry, `${viewport.width}px: answering question causes zero layout shift`);

        // Escape dismisses and returns focus to indicator
        await page.keyboard.press('Escape');
        await pop.waitFor({ state: 'hidden' });
        assert.equal(await indicator(page).getAttribute('aria-expanded'), 'false');
        assert.equal(await page.locator(':focus').evaluate(el => el.classList.contains('pulse-indicator')), true);

        // Re-open and dismiss via outside click (top-left margin outside popover and indicator)
        await indicator(page).click();
        await pop.waitFor({ state: 'visible' });
        await page.mouse.click(4, 24);
        await pop.waitFor({ state: 'hidden' });
        assert.equal(await indicator(page).getAttribute('aria-expanded'), 'false');
      });
    }
  });

} finally {
  await browser.close();
}
