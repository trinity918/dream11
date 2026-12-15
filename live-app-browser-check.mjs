import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { frames } from './src/event-stream.mjs';
import { dwell, loopMs } from './src/live-timeline.mjs';

const base = new URL(process.env.REPLAY_URL || 'http://127.0.0.1:4173');
const liveUrl = new URL('#live', base).href;
const screenshots = 'qa/live-app';
const deadlines = [0];
for (const delay of dwell) deadlines.push(deadlines.at(-1) + delay);
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_BUNDLED === '1' ? {} : {channel: 'chrome'}),
  headless: true,
});

const live = page => page.locator('main.live-app');
const pulse = page => live(page).locator('.live-pulse');
const score = page => live(page).getByRole('region', {name: 'Match score'});
const timeline = page => live(page).getByRole('slider', {name: 'Match timeline'});
const following = page => live(page).getByLabel('Following');
const play = page => live(page).getByRole('button', {name: 'Play', exact: true});
const pause = page => live(page).getByRole('button', {name: 'Pause', exact: true});
const next = page => live(page).getByRole('button', {name: 'Next event', exact: true});
const previous = page => live(page).getByRole('button', {name: 'Previous event', exact: true});
const restart = page => live(page).getByRole('button', {name: 'Restart', exact: true});
const history = page => live(page).getByText('Update history', {exact: true});
const historyList = page => live(page).locator('.live-history');
const speed = page => live(page).getByLabel('Playback speed');
const fanTab = page => live(page).getByRole('button', {name: 'Fan experience', exact: true});
const engineTab = page => live(page).getByRole('button', {name: 'Intelligence engine', exact: true});

const evidence = {
  defaultAutoplay: [],
  checkpoint72: [],
  rainProviderRequests: [],
};

async function checked(label, run) {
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
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await run(page);
    assert.deepEqual(errors, [], 'No unhandled app exceptions');
  } finally {
    await page.close();
  }
}

async function installClock(page) {
  const time = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({time});
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
}

async function waitFrame(page, frame) {
  await page.locator(`main.live-app[data-frame="${frame}"]`).waitFor();
  return live(page);
}

async function startLive(page, {paused = false} = {}) {
  await installClock(page);
  await page.goto(liveUrl);
  await waitFrame(page, 'pre-match');
  assert.equal(await following(page).inputValue(), 'Australia');
  await pause(page).waitFor();
  if (paused) {
    await pause(page).click();
    await play(page).waitFor();
  }
}

async function tick(page, milliseconds, frame) {
  await page.clock.runFor(milliseconds);
  await waitFrame(page, frame);
}

function wallTime(position, playbackSpeed = 1) {
  return Math.round(deadlines[position] / playbackSpeed);
}

async function seek(page, frame) {
  const position = frames.find(item => item.id === frame).position;
  await timeline(page).fill(String(position));
  await waitFrame(page, frame);
}

async function stubUnavailable(page) {
  const requests = [];
  await page.route('**/api/insights', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({status: 503, json: {error: 'Browser QA uses local fallback'}});
  });
  return requests;
}

async function screenshot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path: `${screenshots}/${name}.png`, fullPage: true, animations: 'disabled'});
}

try {
  await mkdir(screenshots, {recursive: true});

  await checked('overview opens Live App and leaves the original replay on its own route', async () => {
    await withPage({viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'}, async page => {
      await installClock(page);
      await page.goto(new URL('#', base).href);
      await page.getByRole('link', {name: /Explore the Live App/i}).waitFor();
      await page.goto(new URL('#overview', base).href);
      const explore = page.getByRole('link', {name: /Explore the Live App/i});
      assert.equal(await explore.getAttribute('href'), '#live');
      await screenshot(page, 'overview-1440');
      await explore.click();
      await waitFrame(page, 'pre-match');
      assert.equal(new URL(page.url()).hash, '#live');
      await page.goBack();
      await explore.waitFor();
      await page.goForward();
      await live(page).waitFor();
      await page.goto(new URL('#replay', base).href);
      await page.getByRole('heading', {level: 1, name: 'One seat left', exact: true}).waitFor();
      await page.getByRole('button', {name: 'Cheer', exact: true}).click();
      await page.locator('#next').click();
      assert.match(await page.locator('#match').innerText(), /81\/7/);
      assert.equal(await live(page).count(), 0);
    });
  });

  await checked('default playback covers 61 ordered stream records, scheduled summary and the loop', async () => {
    await withPage({viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'}, async page => {
      const requests = await stubUnavailable(page);
      await startLive(page);
      evidence.defaultAutoplay.push(await live(page).getAttribute('data-frame'));
      await screenshot(page, 'before-play-1440');
      await timeline(page).focus();
      const timelineInput = await timeline(page).elementHandle();
      let scoreBeforeSummary;
      for (const frame of frames.slice(1)) {
        await tick(page, wallTime(frame.position) - wallTime(frame.position - 1), frame.id);
        evidence.defaultAutoplay.push(await live(page).getAttribute('data-frame'));
        if (frame.id === 'early-clock') scoreBeforeSummary = await score(page).innerText();
        if (frame.id === 'chase-clock') {
          assert.equal(await score(page).innerText(), scoreBeforeSummary);
          assert.equal(await pulse(page).getAttribute('data-state'), 'scheduled');
          assert.match(await pulse(page).innerText(), /77\/5|39 runs/i);
          assert.equal(await timelineInput.evaluate(element => element === document.activeElement), true);
          assert.equal(requests.length, 0);
          await screenshot(page, 'scheduled-update-1440');
        }
        if (frame.id === 'ball-72') {
          assert.equal(await pulse(page).getAttribute('data-state'), 'alert');
          assert.match(await pulse(page).innerText(), /any Bangladesh win/i);
          await screenshot(page, 'ball-72-alert-1440');
        }
        if (frame.id === 'ball-73') {
          assert.equal(await pulse(page).getAttribute('data-state'), 'alert',
            'Autoplay keeps the alert readable across an ordinary delivery');
          assert.match(await pulse(page).innerText(), /ball 72/i);
          assert.match(await pulse(page).innerText(), /any Bangladesh win/i);
        }
      }
      assert.equal(evidence.defaultAutoplay.length, 61);
      assert.equal(new Set(evidence.defaultAutoplay).size, 61);
      assert.equal(wallTime(frames.length), loopMs);
      assert.equal(loopMs, 15_000);
      assert.deepEqual(requests, [{checkpoint: 'rain', team: 'Australia'}]);
      await screenshot(page, 'result-1440');
      await tick(page, wallTime(frames.length) - wallTime(frames.length - 1), 'pre-match');
      await pause(page).waitFor();
    });
  });

  await checked('playback controls, timeline keyboard access and the pace settings work without skipping state', async () => {
    await withPage({viewport: {width: 390, height: 844}, reducedMotion: 'reduce'}, async page => {
      await stubUnavailable(page);
      await startLive(page, {paused: true});
      await page.clock.runFor(3_000);
      await waitFrame(page, 'pre-match');
      assert.equal(await previous(page).isDisabled(), true);
      assert.deepEqual((await speed(page).locator('option').evaluateAll(options => options.map(option => option.value))).sort(),
        ['0.1', '0.25', '0.5', '1']);
      await speed(page).selectOption('0.25');
      await timeline(page).press('ArrowRight');
      await waitFrame(page, 'chase-seed');
      assert.equal(await timeline(page).inputValue(), '1');
      await previous(page).click();
      await waitFrame(page, 'pre-match');
      await play(page).click();
      await page.clock.runFor(wallTime(1, .25) - 1);
      await waitFrame(page, 'pre-match');
      await tick(page, 1, 'chase-seed');
      await pause(page).click();
      await seek(page, 'ball-72');
      await page.clock.runFor(500);
      await waitFrame(page, 'ball-72');
      await following(page).selectOption('Bangladesh');
      await waitFrame(page, 'ball-72');
      assert.match(await pulse(page).innerText(), /can still win/i);
      await following(page).selectOption('Afghanistan');
      await waitFrame(page, 'ball-72');
      assert.equal(await pulse(page).getAttribute('data-state'), 'monitoring');
      assert.match(await pulse(page).innerText(), /defend the target/i);
      const mute = live(page).getByRole('button', {name: 'Mute Pulse', exact: true});
      await mute.click();
      assert.equal(await pulse(page).getAttribute('data-state'), 'muted');
      await live(page).getByRole('button', {name: 'Unmute Pulse', exact: true}).click();
      assert.equal(await pulse(page).getAttribute('data-state'), 'monitoring');
      await restart(page).click();
      await waitFrame(page, 'pre-match');
    });
  });

  await checked('all trace stages are explorable and mobile views have usable controls', async () => {
    for (const viewport of [{width: 320, height: 568}, {width: 390, height: 844}, {width: 667, height: 375}, {width: 1366, height: 768}]) {
      await withPage({viewport, reducedMotion: 'reduce', hasTouch: viewport.width < 700}, async page => {
        await stubUnavailable(page);
        await startLive(page, {paused: true});
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const button = await play(page).boundingBox();
        assert.ok(button && button.x >= 0 && button.width >= 32 && button.x + button.width <= viewport.width,
          `Playback is reachable at ${viewport.width}px: ${JSON.stringify(button)}`);
        await seek(page, 'ball-72');
        const position = await timeline(page).inputValue();
        await engineTab(page).click();
        const trace = live(page).locator('.trace-node');
        const title = live(page).locator('.trace-detail h3');
        assert.equal(await trace.count(), 10);
        const titles = [];
        for (const node of await trace.all()) {
          await node.click();
          assert.equal(await node.getAttribute('aria-pressed'), 'true');
          assert.equal(await live(page).locator('.trace-node[aria-pressed="true"]').count(), 1);
          titles.push(await title.innerText());
        }
        assert.equal(new Set(titles).size, 10);
        assert.ok(await live(page).locator('.live-metrics').isVisible());
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if ([390, 1366].includes(viewport.width)) await screenshot(page, `engine-${viewport.width}`);

        await fanTab(page).click();
        await waitFrame(page, 'ball-72');
        assert.equal(await timeline(page).inputValue(), position);
        assert.equal(await following(page).inputValue(), 'Australia');
        if ([320, 390].includes(viewport.width)) await screenshot(page, `fan-72-${viewport.width}`);
      });
    }
  });

  await checked('rain requests one grounded detail, keeps it with the reached insight, and discards an invalidated reply', async () => {
    for (const rewind of [false, true]) {
      await withPage({viewport: {width: 1366, height: 768}, reducedMotion: 'reduce'}, async page => {
        let accept;
        let release;
        const received = new Promise(resolve => { accept = resolve; });
        const gate = new Promise(resolve => { release = resolve; });
        const detail = 'The last possible qualifying finish for Bangladesh moved from ball 77 to ball 71.';
        await page.route('**/api/insights', async route => {
          const payload = route.request().postDataJSON();
          evidence.rainProviderRequests.push(payload);
          accept(payload);
          await gate;
          await route.fulfill({json: {id: 'Australia:rain', route: 'openai', outcome: 'verified', cache: 'hit',
            attempts: 0, completions: 0, latencyMs: 15,
            enriched: {addedFact: 'deadline', addedText: 'Untrusted provider prose must never be used.'}}});
        });
        const response = page.waitForResponse(candidate => candidate.url().endsWith('/api/insights'));
        try {
          await startLive(page, {paused: true});
          await seek(page, 'ball-70');
          await next(page).click();
          await waitFrame(page, 'rain');
          assert.deepEqual(await received, {checkpoint: 'rain', team: 'Australia'});
          assert.match(await pulse(page).innerText(), /114.*19 overs/i);
          if (rewind) await seek(page, 'ball-70');
          else {
            await play(page).click();
            const rainPosition = frames.find(frame => frame.id === 'rain').position;
            await tick(page, Math.round(dwell[rainPosition]), 'cooldown-clock');
          }
        } finally {
          release();
        }
        await (await response).finished();
        await history(page).click();
        if (rewind) assert.ok(!(await historyList(page).innerText()).includes(detail));
        else await historyList(page).getByText(detail).waitFor();
        assert.equal(await live(page).getByText('Untrusted provider prose must never be used.', {exact: true}).count(), 0);
        await engineTab(page).click();
        const metrics = (await live(page).locator('.live-metrics').innerText()).replace(/\s+/g, ' ');
        console.log(`Mocked rain reply ${rewind ? 'after rewinding' : 'after a forward tick'}: ${metrics}`);
        assert.match(metrics, /cache.*1|1.*cache/i);
      });
    }
  });

  await checked('ball 72 reflects fan eligibility and keeps dismissed insights in history', async () => {
    for (const team of ['Australia', 'Bangladesh', 'Afghanistan']) {
      await withPage({viewport: {width: 1366, height: 768}, reducedMotion: 'reduce'}, async page => {
        const requests = await stubUnavailable(page);
        await startLive(page, {paused: true});
        await following(page).selectOption(team);
        await seek(page, 'ball-71');
        assert.match(await score(page).innerText(), /82\/7/);
        if (team === 'Australia') await screenshot(page, 'ball-71-monitoring-1366');
        await next(page).click();
        await waitFrame(page, 'ball-72');
        assert.match(await score(page).innerText(), /82\/7/);
        const observed = await pulse(page).getAttribute('data-state');
        evidence.checkpoint72.push({team, state: observed});
        if (team === 'Afghanistan') {
          assert.notEqual(observed, 'alert');
          assert.equal(await live(page).getByRole('button', {name: 'Dismiss update'}).count(), 0);
        } else {
          assert.equal(observed, 'alert');
          assert.match(await pulse(page).innerText(), team === 'Australia' ? /any Bangladesh win/i : /can still win/i);
          assert.match(await pulse(page).innerText(), /32 runs.*42 balls/i);
          assert.doesNotMatch(await pulse(page).innerText(), /105\/10|won by|South Africa/i);
          await live(page).getByRole('button', {name: 'Dismiss update'}).click();
          assert.equal(await pulse(page).getAttribute('data-state'), 'monitoring');
          assert.equal(await historyList(page).locator('summary').evaluate(element => element === document.activeElement), true);
          if (team === 'Australia') await screenshot(page, 'ball-72-dismissed-1366');
          await next(page).click();
          await waitFrame(page, 'duplicate-turn');
          assert.equal(await pulse(page).getAttribute('data-state'), 'monitoring');
          await history(page).click();
          assert.equal(await historyList(page).getByText(/Qualification update/).count(), 1);
          await seek(page, 'ball-71');
          assert.equal(await historyList(page).getByText(/Qualification update/).count(), 0,
            'Seeking back never reveals later alerts');
          await next(page).click();
          await waitFrame(page, 'ball-72');
          assert.equal(await pulse(page).getAttribute('data-state'), 'monitoring', 'A dismissed alert does not return on reentry');
          assert.equal(await historyList(page).getByText(/Qualification update/).count(), 1);
        }
        assert.equal(requests.length, 0, 'The ball-72 comparison does not ask for inference');
      });
    }
  });
} finally {
  console.log(`Live App browser evidence ${JSON.stringify(evidence)}`);
  await browser.close();
}
