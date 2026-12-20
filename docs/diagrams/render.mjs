import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const [directory, plantumlJar] = process.argv.slice(2);
if (!directory || !plantumlJar) {
  throw new Error('Usage: node render.mjs <diagram directory> <PlantUML jar>');
}

const require = createRequire(import.meta.url);
const mermaidScript = join(dirname(require.resolve('mermaid/package.json')), 'dist/mermaid.min.js');
const diagramDirectory = resolve(directory);
const mermaidNames = ['system-architecture', 'security-boundaries', 'er-diagram'];
const umlNames = ['use-case'];
const java = ['-Djava.awt.headless=true', '-jar', resolve(plantumlJar)];
const umlSources = umlNames.map(name => name + '.puml');
execFileSync('java', [...java, '-checkonly', ...umlSources], { cwd: diagramDirectory, stdio: 'inherit' });
execFileSync('java', [...java, '-nometadata', '-tsvg', ...umlSources], { cwd: diagramDirectory, stdio: 'inherit' });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1800 }, deviceScaleFactor: 3 });
  await page.addScriptTag({ path: mermaidScript });
  await page.evaluate(() => window.mermaid.initialize({
    startOnLoad: false,
    deterministicIds: true,
    suppressErrorRendering: true,
    flowchart: { useMaxWidth: false },
  }));

  for (const name of mermaidNames) {
    const source = await readFile(join(diagramDirectory, name + '.mmd'), 'utf8');
    const svg = await page.evaluate(async ({ name, source }) => {
      await window.mermaid.parse(source);
      const { svg: markup } = await window.mermaid.render(name, source);
      const document = new DOMParser().parseFromString(markup, 'image/svg+xml');
      if (document.querySelector('parsererror')) {
        throw new Error(`Invalid SVG for ${name}`);
      }
      const svg = document.documentElement;
      const background = document.createElementNS(svg.namespaceURI, 'rect');
      const bounds = svg.getAttribute('viewBox').split(/\s+/);
      for (const [index, attribute] of ['x', 'y', 'width', 'height'].entries()) {
        background.setAttribute(attribute, bounds[index]);
      }
      background.setAttribute('fill', 'white');
      svg.insertBefore(background, svg.querySelector('g'));
      return new XMLSerializer().serializeToString(svg);
    }, { name, source });
    await writeFile(join(diagramDirectory, name + '.svg'), svg + '\n');
  }

  for (const name of [...mermaidNames, ...umlNames]) {
    const svg = await readFile(join(diagramDirectory, name + '.svg'), 'utf8');
    await page.setContent('<body style="margin:0;background:white">' + svg + '</body>');
    await page.locator('svg').first().screenshot({ path: join(diagramDirectory, name + '.png') });
  }
} finally {
  await browser.close();
}
