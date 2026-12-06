import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const DIST_DIR = path.join(process.cwd(), 'dist');
const SCREENSHOT_DIR = process.argv[2] || path.join(process.cwd(), 'test-results');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, safeRel);
      if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath);
      const stat = fs.statSync(fullPath);
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const range = req.headers.range;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
          if (start >= stat.size || start > end) {
            res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': contentType,
          });
          fs.createReadStream(fullPath, { start, end }).pipe(res);
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function worldClient(page, colF, rowF, heightY = 0.08) {
  const pt = await page.evaluate(
    ([c, r, y]) => window.__GAME_DEBUG__?.worldToClient(c, r, y) ?? null,
    [colF, rowF, heightY]
  );
  if (!pt) throw new Error(`Failed worldToClient(${colF}, ${rowF}, ${heightY})`);
  return pt;
}

async function clickBoardTile(page, col, row) {
  const pt = await worldClient(page, col + 0.5, row + 0.5, 0.05);
  await page.mouse.click(pt.x, pt.y);
}

async function dragBoardTiles(page, fromColF, fromRowF, toColF, toRowF) {
  const p1 = await worldClient(page, fromColF, fromRowF, 0.05);
  const p2 = await worldClient(page, toColF, toRowF, 0.05);
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p2.x, p2.y, { steps: 14 });
  await page.mouse.up();
}

async function measurePageFps(page, durationMs = 1000) {
  return page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        let frames = 0;
        const start = performance.now();
        const tick = () => {
          frames++;
          const elapsed = performance.now() - start;
          if (elapsed >= ms) {
            resolve(Math.round((frames * 1000) / elapsed));
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
    durationMs
  );
}

async function main() {
  const { server, url } = await startStaticServer();
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
  });

  const errors = [];
  try {
    // 1. Full HD (1920x1080) Desktop E2E Verification
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => window.game?.isRunning && window.__GAME_DEBUG__?.scene() === 'MenuScene',
      { timeout: 10000 }
    );

    const canvasBox = await page.locator('#game-root canvas').boundingBox();
    if (!canvasBox || canvasBox.width < 1900 || canvasBox.height < 1060) {
      throw new Error(`Expected Full HD canvas >= 1920x1080, got ${JSON.stringify(canvasBox)}`);
    }

    // Verify menu background video is loaded and playing seamlessly
    await page.waitForFunction(
      () => {
        const v = document.getElementById('menu-bg-video');
        return v instanceof HTMLVideoElement && v.readyState >= 2 && v.videoWidth > 0 && !v.paused;
      },
      { timeout: 10000 }
    );

    // Switch locale to Kazakh (kk) and capture Menu screenshot
    await page.locator('[data-testid="locale-kk"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="locale-kk"]')?.classList.contains('btn-active'),
      { timeout: 4000 }
    );
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'menu-kk.png') });

    // Switch back to Russian, capture Russian menu screenshot, and start Act 1 via Campaign dialog
    await page.locator('[data-testid="locale-ru"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="locale-ru"]')?.classList.contains('btn-active'),
      { timeout: 4000 }
    );
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'menu-ru.png') });
    await page.locator('[data-testid="play-btn"]').click();
    await page.locator('[data-testid="campaign-modal"]').waitFor({ state: 'visible', timeout: 3000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'campaign-modal.png') });
    await page.locator('[data-testid="act-1"]').click();
    await page.waitForFunction(() => window.__GAME_DEBUG__?.scene() === 'GameScene', { timeout: 5000 });
    await page.waitForTimeout(250);
    const menuVideoStillMounted = await page.locator('#menu-bg-video').count();
    if (menuVideoStillMounted !== 0) {
      throw new Error('Expected #menu-bg-video to be removed when entering GameScene');
    }

    // 1a. Genuine multi-tile drag roll across snow -> build Nutcracker at col 5, row 2 with discount
    await dragBoardTiles(page, 1.5, 2.5, 5.5, 2.5);
    await page.waitForTimeout(150);

    // 1b. Enable Bowl Mode via DOM dock button, roll & throw bowling snowball down row 1, then disable Bowl Mode
    await page.locator('[data-testid="bowl-mode-btn"]').click();
    await dragBoardTiles(page, 1.5, 1.5, 4.5, 1.5);
    await page.locator('[data-testid="bowl-mode-btn"]').click();

    // 1c. Place defenders across lanes & Snow Cannon
    await page.keyboard.press('Digit1');
    await clickBoardTile(page, 6, 0);
    await clickBoardTile(page, 6, 1);
    await clickBoardTile(page, 6, 3);
    await clickBoardTile(page, 6, 4);
    await page.keyboard.press('Digit2');
    await clickBoardTile(page, 5, 1);

    // Build Barricade and test Salvage refund
    await page.keyboard.press('Digit3');
    await clickBoardTile(page, 7, 4);
    await page.waitForTimeout(100);
    await clickBoardTile(page, 7, 4); // Select existing barricade
    const salvageBtn = page.locator('[data-testid="salvage-btn"]');
    if (await salvageBtn.isVisible()) {
      await salvageBtn.click();
    }

    // 1d. Click Karaganda Terrikon Easter Egg in rear window panorama
    const krgPt = await worldClient(page, 7.3, -0.75, 1.25);
    await page.mouse.click(krgPt.x, krgPt.y);

    // 1e. Open & close Settings modal
    await page.locator('[data-testid="settings-btn"]').click();
    await page.locator('[data-testid="settings-modal"]').waitFor({ state: 'visible', timeout: 3000 });
    await page.locator('[data-testid="toggle-music"]').click();
    await page.locator('[data-testid="toggle-music"]').click();
    await page.locator('[data-testid="toggle-shake"]').click();
    await page.locator('[data-testid="close-settings-btn"]').click();

    // Enable 2x speed and measure FPS
    await page.keyboard.press('KeyF');
    await page.waitForTimeout(1200);
    const measuredFps = await measurePageFps(page, 1000);
    const midSnap = await page.evaluate(() => window.__GAME_DEBUG__?.viewSnapshot());
    const debugFps = await page.evaluate(() => window.__GAME_DEBUG__?.fps() ?? 0);
    const rendererInfo = await page.evaluate(() => window.__GAME_DEBUG__?.rendererMemory());
    const gpuStr = await page.evaluate(() => {
      const c = document.querySelector('#game-root canvas');
      const gl = c?.getContext('webgl2') || c?.getContext('webgl');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    });

    console.log(
      'FHD GameScene mid-run:',
      JSON.stringify({
        towers: midSnap?.towers.length,
        score: midSnap?.score,
        secretUnlocked: midSnap?.secretUnlocked,
        telemetry: midSnap?.telemetry,
        measuredFps,
        debugFps,
        rendererInfo,
        gpuStr,
      })
    );

    if (!midSnap || midSnap.towers.length < 2) {
      throw new Error(`Expected >= 2 towers placed, got ${midSnap?.towers.length}`);
    }
    if (midSnap.telemetry.snowballsRolled < 1 || midSnap.telemetry.snowballsThrown < 1) {
      throw new Error(`Expected genuine snowball roll & throw telemetry, got ${JSON.stringify(midSnap.telemetry)}`);
    }
    if (!midSnap.secretUnlocked || midSnap.score < 150) {
      throw new Error(`Expected Karaganda Easter Egg (+150), got secret=${midSnap.secretUnlocked}, score=${midSnap.score}`);
    }
    const isSwiftShader = /swiftshader|llvmpipe|software/i.test(gpuStr);
    if (!isSwiftShader && measuredFps < 30 && debugFps < 30) {
      throw new Error(`FPS below 30 FPS requirement: measured=${measuredFps}, renderer=${debugFps}`);
    }

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'gameplay-fhd.png') });

    // Drive Act 1 waves to victory cleanly
    for (let step = 0; step < 38; step++) {
      const curScene = await page.evaluate(() => window.__GAME_DEBUG__?.scene());
      if (curScene === 'ResultScene') break;
      const nextBtn = page.locator('[data-testid="next-wave-btn"]');
      if (await nextBtn.isVisible().catch(() => false)) {
        await nextBtn.click();
      }
      if (step % 4 === 0) {
        await page.keyboard.press('Digit1');
        await clickBoardTile(page, 6, step % 5 === 4 ? 4 : 2);
      }
      await page.keyboard.press('KeyR'); // Coal blast if affordable
      await page.waitForTimeout(800);
    }

    await page.waitForFunction(() => window.__GAME_DEBUG__?.scene() === 'ResultScene', { timeout: 20000 });
    await page.waitForTimeout(250);
    const endSnap = await page.evaluate(() => window.__GAME_DEBUG__?.viewSnapshot());
    console.log('ResultScene snap:', JSON.stringify({ wave: endSnap?.wave, treeHp: endSnap?.treeHp, score: endSnap?.score }));
    if (!endSnap?.finished || endSnap.treeHp <= 0) {
      throw new Error(`Expected Act 1 victory in E2E run, got treeHp=${endSnap?.treeHp}`);
    }

    // Save score in DOM leaderboard
    await page.locator('[data-testid="name-input"]').fill('TerriconFHD');
    await page.locator('[data-testid="save-score-btn"]').click();
    await page.waitForTimeout(200);
    const toastText = await page.locator('#saved-toast').textContent();
    if (!toastText || !toastText.trim()) {
      throw new Error('Expected saved score confirmation toast');
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'result-fhd.png') });

    // Restart Act and assert clean state reset + GPU resource leak check
    const beforeMem = await page.evaluate(() => window.__GAME_DEBUG__?.rendererMemory());
    await page.locator('[data-testid="restart-btn"]').click();
    await page.waitForFunction(() => window.__GAME_DEBUG__?.scene() === 'GameScene', { timeout: 5000 });
    await page.waitForTimeout(250);
    const restartSnap = await page.evaluate(() => window.__GAME_DEBUG__?.viewSnapshot());
    const afterMem = await page.evaluate(() => window.__GAME_DEBUG__?.rendererMemory());
    console.log('Restart check:', JSON.stringify({ restartWave: restartSnap?.wave, restartTowers: restartSnap?.towers.length, beforeMem, afterMem }));
    if (!restartSnap || restartSnap.towers.length !== 0 || restartSnap.wave !== 1 || restartSnap.score !== 0) {
      throw new Error(`Restart did not reset cleanly: ${JSON.stringify(restartSnap)}`);
    }
    if (beforeMem && afterMem && (afterMem.geometries > beforeMem.geometries + 2 || afterMem.textures > beforeMem.textures + 1)) {
      throw new Error(`GPU resource leak suspected across Restart: before=${JSON.stringify(beforeMem)}, after=${JSON.stringify(afterMem)}`);
    }
    await context.close();

    // 2. Portrait Mobile Touch Verification (390x844) + 90-degree camera orbit check
    const mobContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobPage = await mobContext.newPage();
    mobPage.on('pageerror', (err) => errors.push(`mobile pageerror: ${err.message}`));
    await mobPage.goto(url, { waitUntil: 'networkidle' });
    await mobPage.waitForFunction(() => window.__GAME_DEBUG__?.scene() === 'MenuScene', { timeout: 10000 });
    await mobPage.waitForTimeout(200);

    const overflow = await mobPage.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (overflow.scrollW > overflow.innerW) {
      throw new Error(`Mobile horizontal overflow detected: ${JSON.stringify(overflow)}`);
    }

    const playBtnBox = await mobPage.locator('[data-testid="play-btn"]').boundingBox();
    if (!playBtnBox || playBtnBox.height < 44) {
      throw new Error(`Mobile Play CTA below 44px touch target: ${JSON.stringify(playBtnBox)}`);
    }
    await mobPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'menu-mobile.png') });

    await mobPage.locator('[data-testid="play-btn"]').tap();
    await mobPage.locator('[data-testid="act-1"]').tap();
    await mobPage.waitForFunction(() => window.__GAME_DEBUG__?.scene() === 'GameScene', { timeout: 5000 });
    await mobPage.waitForTimeout(300);

    // Verify 90-degree portrait camera rotation:
    // burrows (col 0) at TOP (smaller Y), tree (col 8) at BOTTOM (larger Y); rows span horizontally > 200px
    const pTop = await worldClient(mobPage, 0.5, 2.5, 0.05);
    const pBot = await worldClient(mobPage, 8.5, 2.5, 0.05);
    const pLeft = await worldClient(mobPage, 4.5, 0.5, 0.05);
    const pRight = await worldClient(mobPage, 4.5, 4.5, 0.05);
    console.log('Mobile 90deg projection:', JSON.stringify({ pTop, pBot, pLeft, pRight }));
    if (!(pTop.y < pBot.y && Math.abs(pLeft.x - pRight.x) > 200 && pLeft.x > 0 && pRight.x > 0 && pLeft.x < 390 && pRight.x < 390)) {
      throw new Error(`Portrait 90-degree camera orbit check failed: top=${JSON.stringify(pTop)}, bot=${JSON.stringify(pBot)}, left=${JSON.stringify(pLeft)}, right=${JSON.stringify(pRight)}`);
    }

    // Tap tile (6, 2) to place defender via touch
    const mobTapTile = await worldClient(mobPage, 6.5, 2.5, 0.05);
    await mobPage.touchscreen.tap(mobTapTile.x, mobTapTile.y);
    await mobPage.waitForTimeout(200);

    // Tap Karaganda Terrikon souvenir tucked onto the fireplace mantel shelf in portrait view
    const tutDismiss = mobPage.locator('[data-testid="tutorial-dismiss"]');
    if (await tutDismiss.isVisible().catch(() => false)) {
      await tutDismiss.tap();
      await mobPage.waitForTimeout(100);
    }
    const mobKrg = await worldClient(mobPage, -1.27, 3.63, 1.2);
    await mobPage.touchscreen.tap(mobKrg.x, mobKrg.y);
    await mobPage.waitForTimeout(200);

    const mobSnap = await mobPage.evaluate(() => window.__GAME_DEBUG__?.viewSnapshot());
    console.log('Mobile GameScene snap:', JSON.stringify({ towers: mobSnap?.towers.length, secret: mobSnap?.secretUnlocked, snowBank: mobSnap?.snowBank }));
    if (!mobSnap || mobSnap.towers.length < 1) {
      throw new Error(`Expected >= 1 tower on mobile touch tap, got ${mobSnap?.towers.length}`);
    }
    if (!mobSnap.secretUnlocked) {
      throw new Error('Expected Karaganda souvenir Easter egg to unlock via portrait mobile tap');
    }

    await mobPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'gameplay-mobile.png') });
    await mobContext.close();

    if (errors.length > 0) {
      throw new Error(`Browser errors detected:\n${errors.join('\n')}`);
    }
    console.log('FULL E2E Playwright verification passed with 0 errors!');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
