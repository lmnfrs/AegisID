import { spawn } from 'node:child_process';

const rpsOnly = process.argv.includes('--rps-only');

const services = [
  ...(rpsOnly ? [] : [{ name: 'IDP:5173', script: 'dev', color: '\x1b[34m' }]),
  { name: 'SIS:5174', script: 'dev:sis', color: '\x1b[31m' },
  { name: 'LMS:5175', script: 'dev:lms', color: '\x1b[36m' },
  { name: 'HR :5176', script: 'dev:hr', color: '\x1b[35m' },
];

const reset = '\x1b[0m';
const children = [];

for (const svc of services) {
  const child = spawn('pnpm', ['run', svc.script], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });

  const prefix = `${svc.color}[${svc.name}]${reset}`;
  child.stdout.on('data', (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line) process.stdout.write(`${prefix} ${line}\n`);
    }
  });
  child.stderr.on('data', (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line) process.stderr.write(`${prefix} ${line}\n`);
    }
  });
  child.on('exit', (code) => {
    if (code && code !== 0) {
      process.stderr.write(`${prefix} exited with code ${code}\n`);
    }
  });

  children.push(child);
}

function shutdown() {
  for (const child of children) {
    child.kill('SIGINT');
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);