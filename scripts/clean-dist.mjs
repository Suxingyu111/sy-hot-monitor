import fs from 'node:fs';
import path from 'node:path';

const distPath = path.resolve('dist');

fs.rmSync(distPath, { force: true, recursive: true });
console.log('removed dist/');

