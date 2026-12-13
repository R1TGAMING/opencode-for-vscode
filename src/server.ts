// Owns the opencode server process (or attaches to an external one) and exposes an authed fetch.
import { spawn, ChildProcess } from 'child_process';
import * as vscode from 'vscode';

export interface ServerHandle {
	baseUrl: string;
	password: string;
}

export class ServerError extends Error {
	constructor(message: string, readonly missingBinary = false) {
		super(message);
	}
}

export function basicAuth(password: string): string {
	return 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
}

export class OpenCodeServer {
	private child?: ChildProcess;
	private handle?: ServerHandle;

	constructor(private readonly output: vscode.OutputChannel) {}

	get current(): ServerHandle | undefined {
		return this.handle;
	}

	async start(directory: string): Promise<ServerHandle> {
		if (this.handle) {
			return this.handle;
		}
		const cfg = vscode.workspace.getConfiguration('opencode');
		const external = process.env.OPENCODE_SERVER_URL || cfg.get<string>('serverUrl');
		if (external) {
			const password = process.env.OPENCODE_PASSWORD || cfg.get<string>('password') || '';
			this.handle = { baseUrl: external.replace(/\/$/, ''), password };
			await this.assertHealthy(this.handle);
			return this.handle;
		}
		const binary = cfg.get<string>('binaryPath') || 'opencode';
		this.handle = await this.spawn(binary, directory);
		return this.handle;
	}

	private spawn(binary: string, directory: string): Promise<ServerHandle> {
		const child = spawn(binary, ['serve', '--hostname', '127.0.0.1', '--port', '0'], {
			cwd: directory,
			env: process.env,
		});
		this.child = child;
		return new Promise<ServerHandle>((resolve, reject) => {
			let buf = '';
			const timer = setTimeout(() => fail(new ServerError('opencode serve did not report a port in 20s')), 20000);
			const fail = (err: Error) => {
				clearTimeout(timer);
				child.stdout?.off('data', onData);
				reject(err);
			};
			const onData = (d: Buffer) => {
				this.output.append(d.toString());
				buf += d.toString();
				const port = buf.match(/server listening on http:\/\/127\.0\.0\.1:(\d+)/);
				const pw = buf.match(/server password (\S+)/) || (process.env.OPENCODE_PASSWORD ? ['' , process.env.OPENCODE_PASSWORD] : null);
				if (port && pw) {
					clearTimeout(timer);
					child.stdout?.off('data', onData);
					child.on('exit', () => this.output.appendLine('[opencode server exited]'));
					resolve({ baseUrl: `http://127.0.0.1:${port[1]}`, password: pw[1] });
				}
			};
			child.stdout?.on('data', onData);
			child.stderr?.on('data', (d: Buffer) => this.output.append(d.toString()));
			child.on('error', (err: NodeJS.ErrnoException) =>
				fail(new ServerError(err.code === 'ENOENT' ? `opencode binary not found: ${binary}` : err.message, err.code === 'ENOENT')),
			);
			child.on('exit', (code) => fail(new ServerError(`opencode serve exited (code ${code}). See "OpenCode" output.`)));
		});
	}

	private async assertHealthy(h: ServerHandle): Promise<void> {
		const res = await fetch(`${h.baseUrl}/api/info`, { headers: { Authorization: basicAuth(h.password) } });
		if (!res.ok) {
			throw new ServerError(`Server at ${h.baseUrl} rejected credentials (${res.status}). Set OPENCODE_PASSWORD.`);
		}
	}

	dispose(): void {
		this.child?.kill();
		this.child = undefined;
		this.handle = undefined;
	}
}
