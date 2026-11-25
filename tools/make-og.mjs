#!/usr/bin/env node
// Photographic social preview; the approved real logo can replace the wordmark later.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {loadPlaywright} from './dev-deps.mjs';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const image=readFileSync(join(root,'src/assets/photos/jay/jay-excavator-hillside-1280.webp')).toString('base64');
const font=readFileSync(join(root,'src/assets/fonts/big-shoulders-display-latin-800.woff2')).toString('base64');
const {chromium}=loadPlaywright();
const browser=await chromium.launch({headless:true,...(['win32','darwin'].includes(process.platform)?{channel:'chrome'}:{})});
try {
 const page=await browser.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1});
 await page.setContent('<!doctype html><html><head><style>@font-face{font-family:Birdies;src:url(data:font/woff2;base64,'+font+')}*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#0f0d0b;color:#efe8dc}img{position:absolute;width:1200px;height:630px;object-fit:cover}.shade{position:absolute;inset:0;background:linear-gradient(90deg,#0f0d0be6,#0f0d0b33)}.copy{position:absolute;left:70px;bottom:75px}h1{font:800 130px/1 Birdies,Impact,sans-serif;letter-spacing:.02em;margin:0}p{font:24px Arial,sans-serif;letter-spacing:.1em;margin:16px 0 0}</style></head><body><img src="data:image/webp;base64,'+image+'" alt=""><div class="shade"></div><div class="copy"><h1>BIRDIE’S</h1><p>FLEET SERVICE &amp; BACKCOUNTRY REPAIR</p></div></body></html>');
 await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:join(root,'src/assets/og.png')});
 // Pillow is a development-only tool; indexed PNG keeps the social image under 200 KB.
 execFileSync('python3',['-c',"from PIL import Image; import sys; p=sys.argv[1]; Image.open(p).convert('RGB').quantize(colors=64).save(p,optimize=True)",join(root,'src/assets/og.png')]);
 console.log('Photographic og.png generated: 1200x630, real excavator photograph.');
}finally{await browser.close()}
