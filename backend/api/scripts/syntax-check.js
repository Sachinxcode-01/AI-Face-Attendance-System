'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function walk(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

const files = walk(path.join(__dirname, '../src'));
for (const file of files) {
  execFileSync(process.execPath, ['-c', file], { stdio: 'inherit' });
}
console.log(`✅ Syntax check passed for ${files.length} backend source files.`);
