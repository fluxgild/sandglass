#!/usr/bin/env node
/** 扫描源码里所有 t('...') / t("...") / t(`...`) 的 key，输出 JSON 数组。 */
import { readFileSync, writeFileSync, globSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const files = globSync('src/**/*.{ts,tsx}').filter((f) => !f.includes('/test/') && !f.includes('/i18n/'));
const keys = new Set();

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const walk = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(t|_t|tIn|tc)$/.test(node.expression.text)) {
      const a = node.arguments[0];
      if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) keys.add(a.text);
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
}

const out = process.argv[2] || 'src/i18n/keys.json';
writeFileSync(out, JSON.stringify([...keys].sort(), null, 2));
console.log(`keys: ${keys.size} -> ${out}`);
