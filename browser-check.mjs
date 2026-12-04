import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
await mkdir('qa',{recursive:true});
import {chromium} from 'playwright';
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  for (const viewport of [{width:320,height:640},{width:390,height:844},{width:1440,height:900}]) {
    const page = await browser.newPage({viewport,reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:4173');
    await page.locator('h2').waitFor();
    assert.equal(await page.locator('h2').innerText(),'Who should I cheer for?');
    assert.ok(await page.locator('.seat img').evaluate(image => image.complete && image.naturalWidth > 0));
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
    assert.equal(await page.locator('#path-Bangladesh').evaluate(el => getComputedStyle(el).transitionDuration),'0s');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({path:'qa/turn-' + viewport.width + '.png',fullPage:true});
    await page.locator('#back').click();
    assert.match(await page.locator('#match').innerText(),/81\/7/);
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'hidden');
    await page.locator('#next').click();
    await page.locator('#next').click();
    assert.match(await page.locator('#match').innerText(),/98\/8/);
    assert.equal(await page.getByText('Afghanistan take the seat.').count(),0);
    await page.getByRole('button',{name:'Cheer',exact:true}).click();
    await page.locator('#next').click();
    assert.equal(await page.locator('h2').innerText(),'Afghanistan take the seat.');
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

