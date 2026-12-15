import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
await mkdir('qa',{recursive:true});
import {chromium} from 'playwright';
const replayUrl = process.env.REPLAY_URL || 'http://127.0.0.1:4173';
const replayOrigin = new URL(replayUrl).origin;
const browser = await chromium.launch({...(process.env.PLAYWRIGHT_BUNDLED === '1' ? {} : {channel:'chrome'}),headless:true});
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
    // Masthead controls come first: the Pulse indicator, then the section navigation
    // (Contents trigger on compact screens, six section links on wide screens).
    const navStops = [];
    await page.keyboard.press('Tab');
    while (navStops.length < 8 && await page.locator(':focus').evaluate(el => Boolean(el.closest('.masthead, .section-strip')))) {
      navStops.push(await page.locator(':focus').evaluate(el => el.className || el.getAttribute('href')));
      await page.keyboard.press('Tab');
    }
    assert.match(navStops[0],/^pulse-indicator\b/,'Pulse is the first stop');
    assert.equal(navStops.length,viewport.width >= 768 && viewport.height >= 700 ? 7 : 2,'Indicator plus section navigation: ' + navStops.join(', '));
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
    await page.getByText('Ask about this moment',{exact:true}).click();
    await page.getByRole('button',{name:'What does the score mean?'}).click();
    assert.ok(await page.locator('details .response p').innerText());
    await page.getByText('Show the maths',{exact:true}).click();
    assert.match(await page.locator('#maths-content').innerText(),/73 legal balls/);
    await page.locator('#restart').click();
    assert.equal(await page.locator('#next').isVisible(),false);
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'hidden');
    assert.deepEqual(errors,[]);
    console.log(viewport.width + 'px full replay, keyboard, reduced motion, Back and Restart passed');
    await page.getByRole('link',{name:/What if Bangladesh wins either way/}).click();
    for (const [score, balls] of [[116,73],[119,75],[121,77]]) {
      await page.getByRole('button',{name:score + ' runs'}).click();
      assert.match(await page.locator('.endings section').first().innerText(),new RegExp(balls + ' balls'));
      assert.match(await page.locator('.endings section').last().innerText(),new RegExp((balls + 1) + ' balls'));
      assert.deepEqual(await page.locator('.endings h2').allTextContents(),['Bangladesh','Australia']);
    }
    await page.getByText('Back to the replay',{exact:true}).click();
    await page.getByRole('button',{name:'Worry',exact:true}).click();
    await page.locator('#next').click();
    await page.locator('#next').click();
    await page.getByRole('link',{name:/Rewind one ball/}).click();
    await page.getByRole('heading',{name:'The route is still open.'}).waitFor();
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'hidden');
    await page.getByRole('link',{name:/Play the next ball/}).click();
    await page.getByRole('heading',{name:'The route is closed.'}).waitFor();
    assert.equal(await page.locator('#end-Bangladesh').getAttribute('visibility'),'visible');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByText('Back to the replay',{exact:true}).click();
    assert.match(await page.locator('#match').innerText(),/82\/7/);
    console.log(viewport.width + 'px paired outcomes and single-ball rewind passed');
    await page.getByText('Ask about this moment',{exact:true}).click();
    let acceptRequest;
    let finishRequest;
    const pendingRequest = new Promise(resolve => { acceptRequest = resolve; });
    const releaseRequest = new Promise(resolve => { finishRequest = resolve; });
    await page.route('**/api/chat', async route => {
      acceptRequest();
      await releaseRequest;
      await route.fulfill({json:{topic:'How does timing matter?',source:'AI-selected match facts'}});
    });
    await page.getByLabel('Your question').fill('How did timing change?');
    await page.getByRole('button',{name:'Ask',exact:true}).click();
    await pendingRequest;
    await page.getByLabel('Following').selectOption('Afghanistan');
    finishRequest();
    await page.getByText('Ask about this moment',{exact:true}).click();
    await page.getByRole('button',{name:'Who needs to win?',exact:true}).click();
    assert.match(await page.locator('details .response').innerText(), /Defend the target/);
    assert.equal(await page.getByText('AI-selected match facts',{exact:true}).count(),0);
    await page.getByLabel('Following').selectOption('Bangladesh');
    assert.match(await page.locator('.condition').innerText(), /route has closed/);
    await page.getByText('Behind the explanation',{exact:true}).click();
    assert.match(await page.locator('details[open]').innerText(), /Bangladesh route closed/);
    await page.locator('.match-links').getByRole('link',{name:/How it works/}).click();
    await page.getByRole('heading',{name:'Intelligence architecture'}).waitFor();
    await page.getByLabel('Viewers',{exact:true}).fill('10');
    assert.match(await page.locator('.endings').innerText(),/1,000 calls/);
    assert.match(await page.locator('.endings').innerText(),/15 calls/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole('link',{name:'Back to the replay'}).click();
    assert.match(await page.locator('#match').innerText(),/82\/7/);
    assert.equal(await page.getByLabel('Following').inputValue(),'Bangladesh');
    await page.close();
  }
  const layoutViewports = [
    [280,653], [320,640], [390,844], [667,375], [720,900], [721,900],
    [735,900], [736,900], [768,1024], [831,930], [832,930], [1024,768],
    [1280,800], [1366,768], [1440,900], [1920,1080]
  ];
  const routeHeadings = [
    ['#replay','One seat left'], ['#ball-71','One ball apart'], ['#ball-72','One ball apart'],
    ['#endings','Two endings'], ['#solution','Intelligence architecture'],
    ['#journey','User journey'], ['#qualification','Who can still qualify?'], ['#intelligence','Three fans, one match'],
    ['#lab','Scenario lab'], ['#architecture','Intelligence architecture']
  ];
  for (const [width,height] of layoutViewports) {
    const page = await browser.newPage({viewport:{width,height}});
    let pageFrame;
    for (const [route,title] of routeHeadings) {
      await page.goto(replayUrl + '/' + route);
      await page.getByRole('heading',{level:1,name:title,exact:true}).waitFor();
      if (route === '#ball-71' || route === '#ball-72') {
        await page.getByText(route === '#ball-71' ? 'Ball 71 · Tanzim takes a single' : 'Ball 72 · Litton scores nothing',{exact:true}).waitFor();
      }
      const layout = await page.evaluate(async () => {
        await document.fonts.ready;
        const heading = document.querySelector('h1');
        const frame = document.querySelector('.masthead').getBoundingClientRect();
        return {
          frame: [frame.left, frame.right],
          bodyFont: getComputedStyle(document.body).fontSize,
          nativeScale: visualViewport.scale === 1 && [document.documentElement,document.body,document.querySelector('main')]
            .every(element => getComputedStyle(element).zoom === '1'),
          fits: document.documentElement.scrollWidth <= innerWidth && heading.scrollWidth <= heading.clientWidth,
          fontsLoaded: document.fonts.check('900 3rem "Barlow Condensed"') && document.fonts.check('400 1rem "DM Sans"')
        };
      });
      assert.ok(layout.nativeScale, width + ' ' + route + ' renders at native scale without CSS zoom');
      assert.ok(layout.fits && layout.fontsLoaded, width + ' ' + route + ' fits with both fonts loaded');
      pageFrame ??= {frame:layout.frame, bodyFont:layout.bodyFont};
      assert.deepEqual({frame:layout.frame, bodyFont:layout.bodyFont},pageFrame,width + ' ' + route + ' shares the frame and type scale');
      if (route === '#endings' && width === 280) {
        assert.ok(await page.locator('.endings h2').evaluateAll(headings => headings.every(heading => {
          const text = document.createRange();
          text.selectNodeContents(heading);
          return text.getClientRects().length === 1;
        })), 'Narrow outcome cards keep both team names whole');
      }
      if (route === '#solution' && [390,768,1366].includes(width)) {
        const fields = await page.locator('.cost-fields input').evaluateAll(inputs => inputs.map(input => {
          const {top,left,right,width,height} = input.getBoundingClientRect();
          return {top,left,right,width,height};
        }));
        assert.equal(fields.length,5);
        assert.ok(fields.every(field => field.height >= 44), 'Calculator controls have usable target heights');
        if (width < 1366) {
          const [viewers,updates,changes,groups,price] = fields;
          assert.equal(viewers.top,updates.top);
          assert.equal(changes.top,groups.top);
          assert.ok(price.top > changes.top);
          assert.deepEqual([price.left,price.right],[viewers.left,updates.right]);
        } else {
          assert.ok(fields.every(field => field.top === fields[0].top), 'Desktop calculator fields share one row');
        }
      }
    }
    await page.goto(replayUrl + '/#replay');
    const coverTitle = await page.locator('#cover-title').boundingBox();
    const seat = await page.locator('.seat img').boundingBox();
    await page.getByRole('button',{name:'Cheer',exact:true}).click();
    await page.locator('#next').click();
    assert.deepEqual(await page.locator('#cover-title').boundingBox(),coverTitle);
    const nextSeat = await page.locator('.seat img').boundingBox();
    assert.equal(nextSeat.height,seat.height);
    if (width >= 832) assert.deepEqual(nextSeat,seat);
    await page.close();
    console.log(width + 'px shared frame, type, and stable replay sizing passed');
  }
  const compactViewports = [
    {width:320,height:568},
    {width:667,height:375}
  ];
  for (const viewport of compactViewports) {
    const page = await browser.newPage({viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2});
    await page.goto(replayUrl);
    await page.locator('#cover-title').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const view = await page.evaluate(() => ({width:visualViewport.width,scale:visualViewport.scale}));
    assert.deepEqual(view,{width:viewport.width,scale:1},'Mobile layout renders at native viewport scale');

    const cheer = page.getByRole('button',{name:'Cheer',exact:true});
    const openingChoice = await cheer.boundingBox();
    assert.ok(openingChoice && openingChoice.y >= 0 && openingChoice.y + openingChoice.height <= viewport.height,
      viewport.width + 'px opening choice must be visible without scrolling');
    await cheer.click();
    await page.locator('#next').click();
    await page.locator('#next').click();
    const turningAction = await page.locator('#next').boundingBox();
    assert.ok(turningAction && turningAction.y >= 0 && turningAction.y + turningAction.height <= viewport.height,
      viewport.width + 'px turning-point action must be visible without scrolling');
    await page.goto(replayUrl + '/#ball-71');
    for (const action of [/Play the next ball/,/Rewind one ball/]) {
      const rewind = page.getByRole('link',{name:action});
      const control = await rewind.boundingBox();
      assert.ok(control && control.y >= 0 && control.y + control.height <= viewport.height,
        viewport.width + 'px ' + action + ' must be visible without scrolling');
      await rewind.click();
    }
    await page.close();
    console.log(viewport.width + '×' + viewport.height + ' touch layout keeps replay actions in view at native scale');
  }
  const desktop = await browser.newPage({viewport:{width:1366,height:768}});
  for (const [route,action] of [['#ball-71','Play the next ball'],['#ball-72','Rewind one ball']]) {
    await desktop.goto(replayUrl + '/' + route);
    await desktop.evaluate(() => document.fonts.ready);
    const control = await desktop.getByRole('link',{name:new RegExp(action)}).boundingBox();
    assert.ok(control && control.y >= 0 && control.y + control.height <= 768,
      route + ' primary rewind action must be visible on a short desktop');
  }
  await desktop.close();
  console.log('1366×768 one-ball views keep both rewind actions in view');
} finally {
  await browser.close();
}

