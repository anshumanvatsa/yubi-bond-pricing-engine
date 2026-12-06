// Static build for hosting: public/ = web/ + src/ + data/ (same layout the dev server exposes).
import { cpSync, rmSync, mkdirSync } from 'node:fs';
rmSync('public', { recursive: true, force: true });
mkdirSync('public', { recursive: true });
cpSync('web', 'public', { recursive: true });
cpSync('src', 'public/src', { recursive: true });
cpSync('data', 'public/data', { recursive: true });
console.log('built public/');
