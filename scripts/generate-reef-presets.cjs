// Run with Playwright installed, or set PLAYWRIGHT_MODULE to its installed module path.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
(async () => {
  const destination = path.join(__dirname, '../static/reef-presets');
  await fs.mkdir(destination, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ path: path.join(__dirname, 'reef-preset-art.js') });
    for (let index = 0; index < 100; index++) {
      const seed = (Math.imul(index + 1, 2654435761) ^ 0x6a09e667) >>> 0;
      const result = await page.evaluate(seed => window.generateReefPreset(seed), seed);
      const id = String(index).padStart(3, '0');
      const names = ['bed', 'shallow', 'middle', 'deep', 'light'];
      for (let layer = 0; layer < names.length; layer++) {
        await fs.writeFile(path.join(destination, `${id}-${names[layer]}.webp`), Buffer.from(result.images[layer].split(',')[1], 'base64'));
      }
      await fs.writeFile(path.join(destination, `${id}.json`), JSON.stringify(result.metadata));
      if ((index + 1) % 10 === 0) console.log(`Baked ${index + 1}/100 reef presets`);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
