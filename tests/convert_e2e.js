// Headless end-to-end test of the converter page.
// usage: node tests/convert_e2e.js <url> <vrm> <outdir> [fbx...]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const [url, vrm, outDir, ...fbx] = process.argv.slice(2);
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(url);
  await page.setInputFiles('#vrmFile', vrm);
  await page.waitForFunction(() => window.__vroidState.avatar || document.getElementById('status').className.includes('error'), null, { timeout: 120000 });
  console.log('status:', await page.textContent('#status'));
  console.log('avatar:', await page.textContent('#avatarInfo'));
  if (fbx.length) {
    await page.setInputFiles('#fbxFiles', fbx);
    await page.waitForFunction((n) => window.__vroidState.fbx.length >= n, fbx.length, { timeout: 120000 });
    console.log('status:', await page.textContent('#status'));
  }
  const assign = await page.evaluate(() => window.__vroidState.assign);
  console.log('assign:', JSON.stringify(assign));
  if (process.env.ASSIGN) {
    await page.evaluate((a) => Object.assign(window.__vroidState.assign, JSON.parse(a)), process.env.ASSIGN);
  }
  if (process.env.ONLY) {
    await page.evaluate((only) => { const keep = only.split(','); for (const k of Object.keys(window.__vroidState.assign)) if (!keep.includes(k)) window.__vroidState.assign[k] = 'none'; }, process.env.ONLY);
  }
  await page.evaluate(() => window.__vroid.playPreview('walk'));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(outDir, 'ui_3d.png') });
  if (process.env.QUALITY) await page.selectOption('#quality', process.env.QUALITY);
  const t0 = Date.now();
  await page.evaluate(() => window.__vroid.build({ install: true }));
  console.log('build time', (Date.now() - t0) / 1000, 's');
  console.log('status:', await page.textContent('#status'));
  const baked = await page.evaluate(async () => {
    const b = window.__vroidState.baked;
    if (!b) return null;
    const buf = new Uint8Array(await b.pngBlob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
    return { png: btoa(s), lua: b.lua };
  });
  if (baked) {
    fs.writeFileSync(path.join(outDir, 'avatar_atlas.png'), Buffer.from(baked.png, 'base64'));
    fs.writeFileSync(path.join(outDir, 'avatar_data.lua'), baked.lua);
    await page.evaluate(() => window.__vroid.playPreview('walk'));
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, 'ui_baked.png') });
  }
  fs.writeFileSync(path.join(outDir, 'console.log'), logs.join('\n'));
  console.log(logs.filter((l) => /error|warn/i.test(l)).slice(0, 20).join('\n'));
  await browser.close();
  process.exit(baked ? 0 : 1);
})();
