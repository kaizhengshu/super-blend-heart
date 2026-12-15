/** Start an interactive BH host with the same discovery boundaries as the batch runner. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { prepareOpencodeEnvironment } from '../.opencode/lib/bh-opencode-environment-lib.js';
import { resolveOpencodeCommand } from './bh-batch-runner/opencode-managed-lib.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const bin=resolveOpencodeCommand();
const child=spawn(bin.shell && /\s/.test(bin.command) ? `"${bin.command}"` : bin.command,process.argv.slice(2),{
 cwd:root,env:prepareOpencodeEnvironment(root),stdio:'inherit',shell:bin.shell,
});
child.on('error',error=>{console.error(error.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
