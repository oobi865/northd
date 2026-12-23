#!/usr/bin/env node
// Pixel Arts supervisor: keeps the API server alive and restarts it on crash.
const { spawn } = require('node:child_process');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const NODE = process.env.PIXEL_NODE || '/Applications/Hermes Agent.app/Contents/Resources/agent-payload/tools/node-26.15.1-darwin-arm64/bin/node';

let restarts = 0;
function start() {
  const child = spawn(NODE, ['server/server.js'], { cwd: ROOT, env: process.env, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (signal === 'SIGTERM') process.exit(0);
    const delay = Math.min(5000, 500 * Math.max(1, restarts++));
    console.log(`[supervisor] server exited (${code || signal}); restarting in ${delay}ms`);
    setTimeout(start, delay);
  });
}
start();
