// 打包: 把 assets/*.glb 內嵌成 base64，連同 three.js 一起打成單一 game.js
// 之後直接雙擊 index.html 即可遊玩 (不需要本機伺服器)。
//   npm install && npm run build
import { build } from 'esbuild';
import fs from 'node:fs';

const dir = 'assets';
const names = ['guard', 'scene', 'booth', 'car_sedan', 'car_suv', 'car_hatch', 'car_van', 'car_pickup'];
let out = '// 自動產生，請勿手動修改 (node build.mjs)\n';
out += 'export const DATA = {\n';
for (const n of names) out += `  ${n}: "${fs.readFileSync(`${dir}/${n}.glb`).toString('base64')}",\n`;
out += '};\n';
out += `export const META = ${fs.readFileSync(`${dir}/cars_meta.json`, 'utf8')};\n`;
fs.writeFileSync('src/assets_data.js', out);

await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2019',
  outfile: 'game.js',
  logLevel: 'info',
});
