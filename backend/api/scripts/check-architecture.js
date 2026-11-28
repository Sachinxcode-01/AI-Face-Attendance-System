'use strict';

const fs = require('fs');
const path = require('path');

const SRC_ROOT = path.resolve(__dirname, '../src');

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.isFile() && entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, `${base}.js`, path.join(base, 'index.js')];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) || null;
}

function extractRequires(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const specs = [];
  const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    specs.push(m[1]);
  }
  return { src, specs };
}

function rel(p) {
  return path.relative(SRC_ROOT, p).replace(/\\/g, '/');
}

function main() {
  const files = walk(SRC_ROOT);
  const graph = new Map();
  const violations = [];

  for (const file of files) {
    const r = rel(file);
    const { src, specs } = extractRequires(file);
    const deps = [];

    for (const spec of specs) {
      const target = resolveImport(file, spec);
      if (!target) continue;
      deps.push(target);
      const targetRel = rel(target);

      // Rule 1: shared/ and repositories/ must never depend on routes/ or controllers/
      if ((r.startsWith('shared/') || r.startsWith('repositories/')) && (targetRel.startsWith('routes/') || targetRel.startsWith('controllers/'))) {
        violations.push(`Forbidden layer dependency: ${r} -> ${targetRel}`);
      }
      // Rule 2: services/ and modules/ must never depend on routes/ or api/
      if ((r.startsWith('services/') || r.startsWith('modules/')) && (targetRel.startsWith('routes/') || targetRel.startsWith('api/'))) {
        violations.push(`Forbidden domain->route dependency: ${r} -> ${targetRel}`);
      }
    }

    // Rule 3: No local ROLE_HIERARCHY duplication outside shared/security/rbac.js
    if (r !== 'shared/security/rbac.js' && /(?:const|let|var)\s+ROLE_HIERARCHY\s*=/.test(src)) {
      violations.push(`Duplicate ROLE_HIERARCHY definition in ${r}`);
    }

    graph.set(file, deps);
  }

  // Rule 4: Detect circular dependencies
  const visiting = new Set();
  const visited = new Set();
  const cycles = [];

  function dfs(node, stack) {
    if (visiting.has(node)) {
      const idx = stack.indexOf(node);
      cycles.push(stack.slice(idx).concat(node).map(rel).join(' -> '));
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    stack.push(node);
    for (const dep of graph.get(node) || []) {
      dfs(dep, stack);
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }

  for (const file of files) {
    if (!visited.has(file)) dfs(file, []);
  }

  if (cycles.length > 0) {
    console.warn(`⚠️  Detected ${cycles.length} circular dependency cycle(s) (non-blocking audit):`);
    cycles.slice(0, 10).forEach((c) => console.warn(`   - ${c}`));
  }

  if (violations.length > 0) {
    console.error('❌ Architectural boundary violations detected:');
    violations.forEach((v) => console.error(`   - ${v}`));
    process.exit(1);
  }

  console.log(`✅ Architecture boundary check passed (${files.length} files, 0 forbidden imports, ${cycles.length} cycle(s)).`);
}

main();
