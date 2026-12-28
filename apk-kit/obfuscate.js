/**
 * Optional HTML/JS obfuscation helper for standalone static packaging.
 * Usage:
 *   npm install -D javascript-obfuscator
 *   node apk-kit/obfuscate.js
 */
import fs from 'node:fs';
import path from 'node:path';
import JavaScriptObfuscator from 'javascript-obfuscator';

const inputPath = path.resolve('dist/index.html');
const outputPath = path.resolve('dist/index.obfuscated.html');

if (!fs.existsSync(inputPath)) {
  console.error('Jalankan "npm run build" terlebih dahulu agar dist/index.html tersedia.');
  process.exit(1);
}

const html = fs.readFileSync(inputPath, 'utf8');
const obfuscated = html.replace(
  /<script(?![^>]*src=)([^>]*)>([\s\S]*?)<\/script>/gi,
  (full, attrs, code) => {
    if (!code.trim()) return full;
    const result = JavaScriptObfuscator.obfuscate(code, {
      compact: true,
      controlFlowFlattening: true,
      controlFlowFlatteningThreshold: 0.5,
      deadCodeInjection: false,
      stringArray: true,
      stringArrayEncoding: ['base64'],
      stringArrayThreshold: 0.75,
    });
    return `<script${attrs}>${result.getObfuscatedCode()}</script>`;
  }
);

fs.writeFileSync(outputPath, obfuscated, 'utf8');
console.log(`Selesai: ${outputPath}`);
