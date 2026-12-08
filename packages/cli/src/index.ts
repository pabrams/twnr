#!/usr/bin/env node
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { devServerPort } from '@twnr/shared';
import { loginGuest, login, register } from './auth.js';
import { connect } from './connect.js';
import { runBot } from './bot.js';
import { runBots } from './bots.js';
import { loadSession, clearSession } from './session.js';
import { listCommands, showCommand } from './meta.js';

function defaultHost(): string {
    if (process.env.TWNR_HOST) return process.env.TWNR_HOST;
    if (process.env.PORT) return `http://localhost:${process.env.PORT}`;
    try {
        const root = execSync('git rev-parse --show-toplevel', {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        return `http://localhost:${devServerPort(root)}`;
    } catch {
        return 'http://localhost:3000';
    }
}

const DEFAULT_HOST = defaultHost();

const USAGE = `twnr — minimal CLI client for the twnr server

usage:
  twnr guest [--host URL]
  twnr register --name N --email E --password P [--host URL]
  twnr login --email E --password P [--host URL]
  twnr connect [--universe N] [--drain-ms N] [--debug] [--pretty]
  twnr bot --script NAME [--universe N] [--param k=v ...] [--debug]
                           run a server-library script headlessly until
                           it finishes or stops (see listScripts)
  twnr bots --script NAME [--count N] [--universe N] [--host URL]
                           [--param k=v ...] [--debug]
                           supervise N bot players (default 3): registers
                           accounts (saved in bots.json), joins the universe,
                           runs the script in each, respawns with backoff
  twnr commands [<name>]   list wire message types for 'connect';
                           with <name>, show that message's payload schema
  twnr whoami
  twnr logout

stdin/stdout for 'connect': one ClientEnvelope JSON per line in,
one ServerEnvelope JSON per line out. Diagnostics on stderr.

Wire message types (from \`twnr commands\`) are not CLI subcommands —
send them as JSON lines on connect's stdin, e.g.:
  echo '{"type":"getShipDetail","shipId":1}' | twnr connect --drain-ms 500
`;

function die(msg: string, code = 1): never {
    process.stderr.write(msg + '\n');
    process.exit(code);
}

async function main(): Promise<void> {
    process.stdout.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EPIPE') process.exit(0);
        throw err;
    });

    const [, , cmd, ...rest] = process.argv;
    if (!cmd || cmd === '-h' || cmd === '--help') {
        process.stdout.write(USAGE);
        return;
    }

    if (cmd === 'guest') {
        const { values } = parseArgs({
            args: rest,
            options: { host: { type: 'string' } },
        });
        const s = await loginGuest(values.host ?? DEFAULT_HOST);
        process.stdout.write(
            JSON.stringify({ userId: s.userId, name: s.name, universeId: s.universeId }, null, 2) +
                '\n',
        );
        return;
    }

    if (cmd === 'login') {
        const { values } = parseArgs({
            args: rest,
            options: {
                host: { type: 'string' },
                email: { type: 'string' },
                password: { type: 'string' },
            },
        });
        if (!values.email || !values.password) die('--email and --password are required');
        const s = await login(values.host ?? DEFAULT_HOST, values.email, values.password);
        process.stdout.write(JSON.stringify({ userId: s.userId }, null, 2) + '\n');
        return;
    }

    if (cmd === 'register') {
        const { values } = parseArgs({
            args: rest,
            options: {
                host: { type: 'string' },
                name: { type: 'string' },
                email: { type: 'string' },
                password: { type: 'string' },
            },
        });
        if (!values.name || !values.email || !values.password) {
            die('--name, --email, and --password are required');
        }
        const s = await register(
            values.host ?? DEFAULT_HOST,
            values.name,
            values.email,
            values.password,
        );
        process.stdout.write(JSON.stringify({ userId: s.userId, name: s.name }, null, 2) + '\n');
        return;
    }

    if (cmd === 'connect') {
        const { values } = parseArgs({
            args: rest,
            options: {
                universe: { type: 'string' },
                'drain-ms': { type: 'string' },
                debug: { type: 'boolean' },
                pretty: { type: 'boolean' },
            },
        });
        const session = loadSession();
        if (!session) die('No session — run `twnr guest` or `twnr login` first.');
        const universeId =
            values.universe !== undefined ? parseInt(values.universe, 10) : session.universeId;
        if (universeId === undefined || isNaN(universeId)) {
            die('--universe N is required (no universeId in session)');
        }
        const drainMs =
            values['drain-ms'] !== undefined ? parseInt(values['drain-ms'], 10) : undefined;
        const exitCode = await connect(session, universeId, {
            drainMs,
            debug: values.debug,
            pretty: values.pretty,
        });
        process.exit(exitCode);
    }

    if (cmd === 'bot') {
        const { values } = parseArgs({
            args: rest,
            options: {
                universe: { type: 'string' },
                script: { type: 'string' },
                param: { type: 'string', multiple: true },
                debug: { type: 'boolean' },
            },
        });
        if (!values.script) die('--script NAME is required');
        const session = loadSession();
        if (!session) die('No session — run `twnr guest` or `twnr login` first.');
        const universeId =
            values.universe !== undefined ? parseInt(values.universe, 10) : session.universeId;
        if (universeId === undefined || isNaN(universeId)) {
            die('--universe N is required (no universeId in session)');
        }
        const params: Record<string, string> = {};
        for (const pair of values.param ?? []) {
            const eq = pair.indexOf('=');
            if (eq <= 0) die(`bad --param "${pair}" (expected k=v)`);
            params[pair.slice(0, eq)] = pair.slice(eq + 1);
        }
        const exitCode = await runBot(session, universeId, values.script, {
            params,
            debug: values.debug,
        });
        process.exit(exitCode);
    }

    if (cmd === 'bots') {
        const { values } = parseArgs({
            args: rest,
            options: {
                universe: { type: 'string' },
                host: { type: 'string' },
                script: { type: 'string' },
                count: { type: 'string' },
                param: { type: 'string', multiple: true },
                debug: { type: 'boolean' },
            },
        });
        if (!values.script) die('--script NAME is required');
        const count = parseInt(values.count ?? '3', 10);
        if (!Number.isInteger(count) || count < 1) die('--count must be >= 1');
        const session = loadSession();
        const host = values.host ?? session?.host ?? DEFAULT_HOST;
        const universeId =
            values.universe !== undefined ? parseInt(values.universe, 10) : session?.universeId;
        if (universeId === undefined || isNaN(universeId)) {
            die('--universe N is required (no universeId in session)');
        }
        const params: Record<string, string> = {};
        for (const pair of values.param ?? []) {
            const eq = pair.indexOf('=');
            if (eq <= 0) die(`bad --param "${pair}" (expected k=v)`);
            params[pair.slice(0, eq)] = pair.slice(eq + 1);
        }
        await runBots(host, universeId, values.script, { count, params, debug: values.debug });
        return;
    }

    if (cmd === 'commands') {
        const types = listCommands();
        const target = rest[0];
        if (!target) {
            for (const t of types) process.stdout.write(t + '\n');
            return;
        }
        if (!types.includes(target)) {
            die(`unknown command: ${target}\n(run \`twnr commands\` to see all)`);
        }
        const def = showCommand(target);
        if (!def) die(`No schema entry found for "${target}".`);
        process.stdout.write(JSON.stringify(def, null, 2) + '\n');
        return;
    }

    if (cmd === 'whoami') {
        const s = loadSession();
        if (!s) die('No session.');
        process.stdout.write(JSON.stringify(s, null, 2) + '\n');
        return;
    }

    if (cmd === 'logout') {
        const removed = clearSession();
        process.stdout.write(removed ? 'session cleared\n' : 'no session\n');
        return;
    }

    if (listCommands().includes(cmd)) {
        die(
            `"${cmd}" is a wire message type, not a CLI subcommand.\n` +
                `Send it as a JSON line on connect's stdin:\n` +
                `  echo '{"type":"${cmd}",...}' | twnr connect --drain-ms 500\n` +
                `See its payload schema with: twnr commands ${cmd}`,
        );
    }
    die(`unknown command: ${cmd}\n\n${USAGE}`);
}

main().catch((err) => {
    process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
});
