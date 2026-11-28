'use strict';

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { env } = require('../src/config/env');

const migrationSchema = new mongoose.Schema({
  version: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  applied_at: { type: Date, default: Date.now },
});

const SchemaMigration = mongoose.models.SchemaMigration || mongoose.model('SchemaMigration', migrationSchema);

async function runMigrations({ direction = 'up', dryRun = false } = {}) {
  await mongoose.connect(env.mongoUrl, { dbName: env.dbName });
  try {
    const files = fs.readdirSync(__dirname)
      .filter((f) => /^\d+_.*\.js$/.test(f))
      .sort();

    if (direction === 'up') {
      const applied = new Set((await SchemaMigration.find().lean()).map((m) => m.version));
      for (const file of files) {
        const version = file.split('_')[0];
        if (applied.has(version)) {
          console.log(`⏭️  Skipping already-applied migration ${file}`);
          continue;
        }
        const mod = require(path.join(__dirname, file));
        console.log(`🚀 Applying migration ${file} (dryRun=${dryRun})...`);
        if (!dryRun) {
          await mod.up(mongoose.connection.db);
          await SchemaMigration.create({ version, name: file });
        }
        console.log(`✅ Completed ${file}`);
      }
    } else if (direction === 'down') {
      const last = await SchemaMigration.findOne().sort({ version: -1 }).lean();
      if (!last) {
        console.log('ℹ️  No applied migrations to roll back.');
        return;
      }
      const mod = require(path.join(__dirname, last.name));
      if (typeof mod.down === 'function') {
        console.log(`⏪ Rolling back ${last.name} (dryRun=${dryRun})...`);
        if (!dryRun) {
          await mod.down(mongoose.connection.db);
          await SchemaMigration.deleteOne({ version: last.version });
        }
        console.log(`✅ Rolled back ${last.name}`);
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  const direction = process.argv.includes('--down') ? 'down' : 'up';
  const dryRun = process.argv.includes('--dry-run');
  runMigrations({ direction, dryRun }).catch((err) => {
    console.error('❌ Migration failed:', err);
    process.exit(1);
  });
}

module.exports = { runMigrations, SchemaMigration };
