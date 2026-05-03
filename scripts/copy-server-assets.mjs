import fs from 'node:fs';
import path from 'node:path';

const source = path.resolve('src/server/storage/schema.sql');
const target = path.resolve('dist/server/storage/schema.sql');

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.copyFileSync(source, target);
