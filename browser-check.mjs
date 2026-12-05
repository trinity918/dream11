import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
await mkdir('qa',{recursive:true});
import {chromium} from 'playwright';
const replayUrl = process.env.REPLAY_URL || 'http://127.0.0.1:4173';
const replayOrigin = new URL(replayUrl).origin;
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  for (const viewport of [{width:320,height:640},{width:390,height:844},{width:1440,height:900}]) {
    const page = await browser.newPage({viewport,reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => {
      if (new URL(request.url()).origin === replayOrigin) {
        errors.push(request.url() + ': ' + request.failure()?.errorText);
      }
    });
    const response = await page.goto(replayUrl);
    assert.ok(response?.ok());
    await page.locator('h2').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('h2').innerText(),'Who should I cheer for?');
    assert.equal(await page.getByText('Afghanistan take the seat.',{exact:true}).count(),0);
    assert.ok(await page.locator('h1').evaluate(heading => heading.scrollWidth <= heading.clientWidth));
    assert.ok(await page.locator('.seat img').evaluate(async image => {
      await image.decode();
      return image.naturalWidth > 0;
    }));
    const strokes = await page.locator('.route').evaluateAll(paths => paths.map(path => {
      const style = getComputedStyle(path);
      return {width:style.strokeWidth,pattern:style.strokeDasharray};
    }));
    assert.equal(new Set(strokes.map(stroke => stroke.width)).size,1);
    assert.equal(new Set(strokes.map(stroke => stroke.pattern)).size,3);
    assert.equal(await page.locator('#next').isVisible(),false);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').innerText(),'Cheer');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#next').isVisible(),true);
    await page.keyboard.press('Tab');
    assert.match(await page.locator(':focus').innerText(),/Next moment/);
    await page.keyboard.press('Enter');
    assert.match(await page.locator('#match').innerText(),/81\/7/);
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'hidden');
    await page.locator('#next').click();
    assert.match(await page.locator('#match').innerText(),/82\/7/);
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'visible');
    assert.equal(await page.locator('.condition').innerText(),'Now any Bangladesh win sends you through.');
    assert.equal(await page.locator('.seat-closed').innerText(),'Their semifinal route is closed.');
    assert.equal(await page.locator('.teams .bangladesh').getByText('Playing',{exact:true}).count(),1);
    assert.equal(await page.locator(':focus').innerText(),'Bangladesh can still win the match.');
    assert.equal(await page.locator('#path-Bangladesh').evaluate(el => getComputedStyle(el).transitionDuration),'0s');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({path:'qa/turn-' + viewport.width + '.png',fullPage:true});
    for (const selector of ['.seat img','.routes','h2','.seat-closed','.condition','#next']) {
      const bounds = await page.locator(selector).boundingBox();
      assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= viewport.height, selector + ' is outside the turning-point viewport: ' + JSON.stringify(bounds));
    }
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('id'),'next');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('id'),'back');
    await page.keyboard.press('Enter');
    assert.match(await page.locator('#match').innerText(),/81\/7/);
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'hidden');
    await page.locator('#next').click();
    await page.locator('#next').click();
    assert.match(await page.locator('#match').innerText(),/98\/8/);
    assert.equal(await page.locator('.prompt').innerText(),'Bangladesh just scored four. If you support Australia, do you cheer?');
    assert.equal(await page.getByText('Afghanistan take the seat.').count(),0);
    await page.getByRole('button',{name:'Cheer',exact:true}).click();
    await page.locator('#next').click();
    assert.equal(await page.locator('h2').innerText(),'Afghanistan take the seat.');
    assert.equal(await page.locator('.teams .afghanistan').getByText('Qualified',{exact:true}).count(),1);
    await page.locator('summary').click();
    assert.match(await page.locator('#maths-content').innerText(),/73 legal balls/);
    await page.locator('#restart').click();
    assert.equal(await page.locator('#next').isVisible(),false);
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'hidden');
    assert.deepEqual(errors,[]);
    console.log(viewport.width + 'px full replay, keyboard, reduced motion, Back and Restart passed');
    await page.close();
  }
} finally {
  await browser.close();
}

