#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const HELP = `BPMN AI Studio, on this computer.

Usage: bpmn-ai-studio [--port <number>] [--no-open]

  --port <number>  Port to listen on (default 4141, or BPMN_STUDIO_PORT).
                   Diagrams are kept per port: another port shows an empty app.
  --no-open        Do not open the browser.
  --version        Print the version.
  --help           Show this help.

Stop it with Ctrl+C.`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function openBrowser(url) {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  const hint = () => console.log(`Open ${url} in your browser.`);
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', hint).unref();
}

async function isThisApp(url) {
  try {
    const response = await fetch(`${url}api/health`, {
      headers: { 'x-bpmn-studio': '1' },
      signal: AbortSignal.timeout(2000),
    });
    return (await response.json()).app === 'bpmn-ai-studio';
  } catch {
    return false;
  }
}

if (Number(process.versions.node.split('.')[0]) < 22) {
  fail(`BPMN AI Studio needs Node 22 or newer; this is Node ${process.versions.node}.`);
}

let values;
try {
  ({ values } = parseArgs({
    options: { port: { type: 'string' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean' }, version: { type: 'boolean' } },
  }));
} catch (error) {
  fail(`${error.message}\n\n${HELP}`);
}

if (values.help) {
  console.log(HELP);
} else if (values.version) {
  console.log(JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8')).version);
} else {
  const port = Number(values.port ?? process.env.BPMN_STUDIO_PORT ?? 4141);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('The port must be a number from 1 to 65535.');
  const url = `http://127.0.0.1:${port}/`;
  const { createStudioServer, listen } = await import('./server.mjs');
  try {
    await listen(createStudioServer(), port);
    console.log(`BPMN AI Studio is running at ${url}\nStop it with Ctrl+C.`);
  } catch (error) {
    if (error.code !== 'EADDRINUSE') fail(`Could not start: ${error.message}`);
    if (!(await isThisApp(url))) {
      fail(`Port ${port} is used by another program. Close it, or choose a port with --port (diagrams are kept per port).`);
    }
    console.log(`BPMN AI Studio is already running at ${url}`);
  }
  if (!values['no-open']) openBrowser(url);
}
