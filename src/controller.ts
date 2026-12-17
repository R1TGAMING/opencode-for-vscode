// Glue: server + client + webview state. One instance shared by sidebar view and popped-out panel.
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { OpenCodeClient } from './client';
import { ensureMessage, isChatModel, toChatMessage, upsertItem } from './normalize';
import {
	ChatMessage,
	ContextChip,
	FileEntry,
	Item,
	ModelRef,
	PermissionRequest,
	ToolItem,
	UiState,
	WebviewMessage,
} from './protocol';
import { OpenCodeServer, ServerError } from './server';

interface Sink {
	post(message: unknown): void;
}

function renderContent(content: any): string | undefined {
	if (!Array.isArray(content)) {
		return undefined;
	}
	const parts = content.map((c: any) => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean);
	return parts.length ? parts.join('\n') : undefined;
}

export class ChatController {
	private server?: OpenCodeServer;
	private client?: OpenCodeClient;
	private unsubscribe?: () => void;
	private readonly sinks = new Set<Sink>();
	private readonly state: UiState = {
		connected: false,
		port: null,
		session: null,
		sessions: [],
		agents: [],
		models: [],
		mode: 'ask',
		busy: false,
		messages: [],
		permissions: [],
		forms: [],
		activeFile: null,
		skills: [],
		mcp: [],
		error: null,
	};
	private initialized = false;
	private sessionFiles = new Map<string, string[]>();
	/** Uploaded attachments for the next prompt: id -> file URI on disk. */
	private uploads = new Map<string, { name: string; size: number; uri: string }>();

	constructor(private readonly output: vscode.OutputChannel) {}

	// ---------- wiring ----------

	attach(sink: Sink): vscode.Disposable {
		this.sinks.add(sink);
		this.push(this.snapshot('state'));
		return new vscode.Disposable(() => this.sinks.delete(sink));
	}

	private push(message: unknown): void {
		for (const sink of this.sinks) {
			sink.post(message);
		}
	}

	private patch(partial: Partial<UiState>): void {
		Object.assign(this.state, partial);
		this.push({ type: 'state', state: partial });
	}

	private snapshot(type: string): { type: string; state: UiState } {
		return { type, state: this.state };
	}

	setActiveFile(file: string | null): void {
		if (this.state.activeFile !== file) {
			this.state.activeFile = file;
			this.push({ type: 'state', state: { activeFile: file } });
		}
	}

	async start(): Promise<void> {
		if (this.initialized) {
			return;
		}
		this.initialized = true;
		const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		if (!folder) {
			this.patch({ error: { message: 'Open a folder to use OpenCode.' } });
			return;
		}
		this.server = new OpenCodeServer(this.output);
		try {
			const handle = await this.server.start(folder);
			this.client = new OpenCodeClient(handle, folder);
			const port = Number(new URL(handle.baseUrl).port);
			this.patch({ connected: true, port, error: null });
		} catch (err: any) {
			const missing = err instanceof ServerError && err.missingBinary;
			this.patch({
				connected: false,
				error: { message: err.message || String(err), action: missing ? 'settings' : 'retry' },
			});
			return;
		}
		await this.hydrate();
		this.subscribe();
	}

	private async hydrate(): Promise<void> {
		if (!this.client) {
			return;
		}
		try {
			// A freshly spawned server answers 503/empty until providers and agents load.
			for (let attempt = 0; attempt < 20; attempt++) {
				try {
					const [agents, models, skills, mcp] = await Promise.all([
						this.client.listAgents(),
						this.client.listModels(),
						this.client.listSkills(),
						this.client.listMcp().catch(() => ({ data: [] as any[] })),
					]);
					// Wait for both: agents load before custom providers' models do.
					if (agents.data?.length && models.data?.length) {
						this.patch({
							agents: (agents.data || [])
								.filter((a) => a.mode !== 'subagent' && !a.hidden)
								.map((a) => ({ id: a.id, name: a.name, mode: a.mode, hidden: a.hidden })),
							models: (models.data || [])
								.filter(isChatModel)
								.map((m) => ({ id: m.id, modelID: m.modelID, providerID: m.providerID, name: m.name, variants: m.variants })),
							skills: (skills.data || []).map((s) => ({ id: s.id, name: s.name, description: s.description })),
							mcp: (mcp.data || []).map((m) => ({ name: m.title || m.name, status: m.status?.status, error: m.status?.error })),
						});
						break;
					}
				} catch {
					// keep retrying while the server warms up
				}
				await new Promise((r) => setTimeout(r, 500));
			}
			// The server indexes skills lazily, so the first answer can be partial.
			void this.refreshSkills();
			// Custom providers can register after the first model list; re-check shortly.
			setTimeout(() => void this.refreshModels(), 2000);
			await this.refreshSessions();
			const first = this.state.sessions[0];
			if (first) {
				await this.openSession(first.id);
			} else {
				await this.newSession();
			}
		} catch (err: any) {
			this.patch({ error: { message: err.message || String(err), action: 'retry' } });
		}
	}

	private async refreshModels(): Promise<void> {
		if (!this.client) {
			return;
		}
		try {
			const res = await this.client.listModels();
			this.patch({
				models: (res.data || [])
					.filter(isChatModel)
					.map((m) => ({ id: m.id, modelID: m.modelID, providerID: m.providerID, name: m.name, variants: m.variants })),
			});
		} catch {
			// keep the last known list
		}
	}

	private async refreshSkills(): Promise<void> {
		if (!this.client) {
			return;
		}
		// Skills keep growing while the server indexes; poll until the count settles.
		let last = -1;
		for (let attempt = 0; attempt < 12; attempt++) {
			const res = await this.client.listSkills().catch(() => undefined);
			const rows = res?.data || [];
			if (rows.length !== last) {
				last = rows.length;
				this.patch({ skills: rows.map((s: any) => ({ id: s.id, name: s.name, description: s.description })) });
			}
			if (rows.length) {
				await new Promise((r) => setTimeout(r, 1000));
				const again = await this.client.listSkills().catch(() => undefined);
				if ((again?.data?.length || 0) <= rows.length) {
					break;
				}
			} else {
				await new Promise((r) => setTimeout(r, 500));
			}
		}
	}

	private async refreshSessions(): Promise<void> {
		if (!this.client) {
			return;
		}
		const res = await this.client.listSessions();
		const sessions = (res.data || []).map((s) => ({ id: s.id, title: s.title, time: s.time }));
		this.patch({ sessions });
	}

	private async openSession(id: string): Promise<void> {
		if (!this.client) {
			return;
		}
		const res = await this.client.get<{ data: any }>(`/api/session/${id}`);
		const s = res.data;
		this.patch({
			session: { id: s.id, title: s.title, agent: s.agent, model: s.model },
			messages: [],
			permissions: [],
			forms: [],
			busy: false,
		});
		const msgs = await this.client.sessionMessages(id);
		const messages: ChatMessage[] = [];
		for (const m of msgs.data || []) {
			const c = toChatMessage(m);
			if (c) {
				messages.push(c);
			}
		}
		this.patch({ messages });
		const perms = await this.client.listPermissions().catch(() => ({ data: [] as any[] }));
		this.patch({ permissions: perms.data.filter((p) => p.sessionID === id) });
		const forms = await this.client.listForms(id).catch(() => ({ data: [] as any[] }));
		this.patch({ forms: forms.data.filter((f) => f.sessionID === id) });
	}

	private async newSession(): Promise<void> {
		if (!this.client) {
			return;
		}
		const fallback = this.state.models[0];
		const def = await this.client.defaultModel().catch(() => undefined);
		const model = def?.data
			? { id: def.data.modelID, providerID: def.data.providerID, variant: def.data.variants?.[0]?.id ?? def.data.variant }
			: fallback
				? { id: fallback.modelID, providerID: fallback.providerID, variant: fallback.variants?.[0]?.id }
				: undefined;
		const agent = this.state.agents[0]?.id;
		const res = await this.client.createSession({ title: 'Untitled', agent, model });
		const s = res?.data;
		if (!s) {
			return;
		}
		await this.refreshSessions();
		await this.openSession(s.id);
	}

	// ---------- SSE ----------

	private subscribe(): void {
		if (!this.client) {
			return;
		}
		this.unsubscribe?.();
		this.unsubscribe = this.client.subscribe(
			(event) => this.onEvent(event),
			() => this.scheduleResubscribe(),
		);
	}

	private resubscribeTimer?: NodeJS.Timeout;

	private scheduleResubscribe(): void {
		clearTimeout(this.resubscribeTimer);
		this.resubscribeTimer = setTimeout(() => {
			if (this.client) {
				this.subscribe();
			}
		}, 2000);
	}

	private onEvent(event: any): void {
		const sessionID: string | undefined = event?.data?.sessionID;
		const current = this.state.session?.id;
		if (sessionID && current && sessionID !== current && event.type.startsWith('session.')) {
			if (event.type === 'session.created' || event.type === 'session.renamed' || event.type === 'session.deleted') {
				void this.refreshSessions();
			}
			return;
		}
		switch (event.type) {
			case 'session.text.delta':
			case 'session.reasoning.delta': {
				const kind = event.type === 'session.text.delta' ? 'text' : 'reasoning';
				const key = `${kind}:${event.data.ordinal}`;
				const isNew = !this.state.messages.some((x) => x.id === event.data.assistantMessageID);
				const message = ensureMessage(this.state.messages, event.data.assistantMessageID);
				// Keep the delta in state so a later full render keeps the streamed text.
				const item = message.items!.find((i) => i.key === key);
				if (item && (item.kind === 'text' || item.kind === 'reasoning')) {
					item.text += event.data.delta;
				} else {
					message.items!.push({ key, kind, text: event.data.delta });
				}
				if (isNew) {
					// The message already carries this delta; sending both doubles the text.
					this.emit({ type: 'message', message });
				} else {
					this.emit({ type: 'delta', messageID: event.data.assistantMessageID, key, kind, text: event.data.delta });
				}
				break;
			}
			case 'session.text.ended':
			case 'session.reasoning.ended': {
				const kind = event.type === 'session.text.ended' ? 'text' : 'reasoning';
				const item: Item = { key: `${kind}:${event.data.ordinal}`, kind, text: event.data.text };
				const isNew = !this.state.messages.some((x) => x.id === event.data.assistantMessageID);
				const message = upsertItem(this.state.messages, event.data.assistantMessageID, item);
				if (isNew) {
					this.emit({ type: 'message', message });
				}
				this.emit({ type: 'item', messageID: event.data.assistantMessageID, key: item.key, item });
				break;
			}
			case 'session.tool.input.started': {
				const item: Item = {
					key: `tool:${event.data.id}`,
					kind: 'tool',
					id: event.data.id,
					name: event.data.name,
					inputText: '',
					status: 'running',
				};
				upsertItem(this.state.messages, event.data.assistantMessageID, item);
				this.emit({ type: 'item', messageID: event.data.assistantMessageID, key: item.key, item });
				break;
			}
			case 'session.tool.input.ended': {
				const m = this.state.messages.find((x) => x.id === event.data.assistantMessageID);
				const existing = m?.items?.find((i) => i.kind === 'tool' && i.id === event.data.id) as ToolItem | undefined;
				if (existing) {
					existing.inputText = event.data.text;
					this.emit({ type: 'item', messageID: event.data.assistantMessageID, key: existing.key, item: existing });
				}
				break;
			}
			case 'session.tool.called': {
				const m = this.state.messages.find((x) => x.id === event.data.assistantMessageID);
				const existing = m?.items?.find((i) => i.kind === 'tool' && i.id === event.data.id) as ToolItem | undefined;
				const item: ToolItem = existing ?? {
					key: `tool:${event.data.id}`,
					kind: 'tool',
					id: event.data.id,
					name: event.data.name || 'tool',
					status: 'running',
				};
				item.input = event.data.input;
				upsertItem(this.state.messages, event.data.assistantMessageID, item);
				this.emit({ type: 'item', messageID: event.data.assistantMessageID, key: item.key, item });
				break;
			}
			case 'session.tool.success':
			case 'session.tool.failed':
			case 'session.tool.progress': {
				const m = this.state.messages.find((x) => x.id === event.data.assistantMessageID);
				const existing = m?.items?.find((i) => i.kind === 'tool' && i.id === event.data.id) as any;
				if (!existing) {
					break;
				}
				if (event.type === 'session.tool.success') {
					existing.status = 'done';
					existing.output = renderContent(event.data.content);
				} else if (event.type === 'session.tool.failed') {
					existing.status = 'error';
					existing.error = event.data.error?.message;
				}
				this.emit({ type: 'item', messageID: event.data.assistantMessageID, key: existing.key, item: existing });
				break;
			}
			case 'form.created': {
				const form = event.data.form;
				if (form.sessionID !== current) {
					break;
				}
				this.patch({ forms: [...this.state.forms.filter((f) => f.id !== form.id), form] });
				break;
			}
			case 'form.replied':
			case 'form.cancelled':
				this.patch({ forms: this.state.forms.filter((f) => f.id !== event.data.id) });
				break;
			case 'permission.asked': {
				const req: PermissionRequest = {
					id: event.data.id,
					sessionID: event.data.sessionID,
					action: event.data.action,
					resources: event.data.resources || [],
					message: event.data.message,
				};
				if (this.state.mode === 'auto') {
					void this.client?.replyPermission(req.sessionID, req.id, 'once').catch(() => undefined);
					break;
				}
				this.patch({ permissions: [...this.state.permissions, req] });
				break;
			}
			case 'permission.replied': {
				this.patch({ permissions: this.state.permissions.filter((p) => p.id !== event.data.requestID) });
				break;
			}
			case 'session.status': {
				this.patch({ busy: event.data.status?.type === 'busy' || event.data.status?.type === 'retry' });
				break;
			}
			case 'session.execution.started':
				this.patch({ busy: true });
				break;
			case 'session.execution.succeeded':
			case 'session.execution.interrupted':
			case 'session.idle':
				this.patch({ busy: false });
				// Token usage lands on the finished messages, so refetch them.
				void this.reloadMessages();
				break;
			case 'session.step.failed':
				this.patch({ error: { message: event.data.error?.message || 'Step failed.' } });
				break;
			case 'session.execution.failed':
				this.patch({
					busy: false,
					error: { message: event.data.error?.message || 'Session failed.' },
				});
				void this.reloadMessages();
				break;
			case 'session.retry.scheduled':
				this.patch({
					busy: true,
					error: {
						message: `Retrying (attempt ${event.data.attempt})${event.data.error?.message ? `: ${event.data.error.message}` : ''}`,
					},
				});
				break;
			case 'session.created':
			case 'session.renamed':
			case 'session.deleted':
				void this.refreshSessions();
				break;
			case 'mcp.status.changed':
				void this.refreshMcp();
				break;
			case 'skill.updated':
				void this.refreshSkills();
				break;
			case 'provider.updated':
			case 'model.updated':
				void this.refreshModels();
				break;
			default:
				break;
		}
	}

	private async refreshMcp(): Promise<void> {
		if (!this.client) {
			return;
		}
		try {
			const res = await this.client.listMcp();
			this.patch({ mcp: (res.data || []).map((m) => ({ name: m.title || m.name, status: m.status?.status, error: m.status?.error })) });
		} catch {
			// keep the last known list
		}
	}

	private async reloadMessages(): Promise<void> {
		if (!this.client || !this.state.session) {
			return;
		}
		try {
			const msgs = await this.client.sessionMessages(this.state.session.id);
			const messages: ChatMessage[] = [];
			for (const m of msgs.data || []) {
				const c = toChatMessage(m);
				if (c) {
					messages.push(c);
				}
			}
			this.patch({ messages });
		} catch {
			// keep current timeline
		}
	}

	private emit(message: unknown): void {
		this.push(message);
	}

	// ---------- webview commands ----------

	async handle(msg: WebviewMessage): Promise<void> {
		switch (msg.type) {
			case 'ready':
				await this.start();
				break;
			case 'prompt':
				await this.sendPrompt(msg.text, msg.chips, msg.skills || [], msg.uploads || []);
				break;
			case 'pickUpload':
				await this.pickUpload();
				break;
			case 'pasteImage':
				await this.savePastedImage(msg.dataUrl, msg.name);
				break;
			case 'abort':
				if (this.client && this.state.session) {
					await this.client.interrupt(this.state.session.id).catch(() => undefined);
					this.patch({ busy: false });
				}
				break;
			case 'newSession':
				await this.newSession();
				break;
			case 'switchSession':
				await this.openSession(msg.sessionID);
				break;
			case 'switchAgent':
				if (this.client && this.state.session) {
					await this.client.switchAgent(this.state.session.id, msg.agent).catch(() => undefined);
					this.patch({ session: { ...this.state.session, agent: msg.agent } });
				}
				break;
			case 'switchModel':
				if (this.client && this.state.session) {
					await this.client
						.switchModel(this.state.session.id, msg.model)
						.catch(() => undefined);
					this.patch({ session: { ...this.state.session, model: msg.model } });
				}
				break;
			case 'mode':
				this.patch({ mode: msg.mode });
				break;
			case 'permissionReply':
				if (this.client && this.state.session) {
					await this.client
						.replyPermission(this.state.session.id, msg.requestID, msg.decision)
						.catch(() => undefined);
				}
				break;
			case 'formReply':
				if (this.client && this.state.session) {
					const reply = msg.cancel
						? this.client.cancelForm(this.state.session.id, msg.formID)
						: this.client.replyForm(this.state.session.id, msg.formID, msg.answer);
					await reply.catch(() => undefined);
				}
				break;
			case 'openFile':
				await this.openFile(msg.path, msg.line);
				break;
			case 'findFiles':
				await this.findFiles(msg.queryId, msg.query);
				break;
			case 'listDir':
				await this.listDir(msg.queryId);
				break;
			case 'refreshMcp':
				await this.refreshMcp();
				break;
			case 'openConfig':
				await this.openConfig();
				break;
			case 'openInEditor':
				await vscode.commands.executeCommand('opencode.openInEditorTab');
				break;
			case 'hide':
				await vscode.commands.executeCommand('workbench.action.closeAuxiliaryBar').then(undefined, () =>
					vscode.commands.executeCommand('workbench.action.toggleAuxiliaryBar'),
				);
				break;
			case 'configure':
				await vscode.commands.executeCommand('workbench.action.openSettings', 'opencode.binaryPath');
				break;
			case 'retry':
				this.patch({ error: null, connected: false });
				this.initialized = false;
				await this.start();
				break;
			case 'dismissError':
				this.patch({ error: null });
				break;
			default:
				break;
		}
	}

	private async sendPrompt(text: string, chips: ContextChip[], skills: string[] = [], uploadIds: string[] = []): Promise<void> {
		if (!this.client || !this.state.session || !text.trim()) {
			return;
		}
		const id = this.state.session.id;
		const userMessage: ChatMessage = {
			id: `local_${Date.now()}`,
			role: 'user',
			time: Date.now(),
			text,
			chips,
			skills,
		};
		const needsTitle = !this.state.session.title || /^untitled$/i.test(this.state.session.title);
		this.patch({ messages: [...this.state.messages, userMessage], busy: true, error: null });
		if (needsTitle) {
			const title = text.split('\n')[0].trim().slice(0, 60);
			if (title) {
				this.patch({ session: { ...this.state.session, title } });
				void this.client.renameSession(id, title).catch(() => undefined);
			}
		}
		try {
			const files = chips.map((c) => {
				const abs = path.isAbsolute(c.path) ? c.path : path.join(this.directory(), c.path);
				const query = c.start ? `?start=${c.start}&end=${c.end ?? c.start}` : '';
				return { uri: `file://${abs}${query}`, name: c.name };
			});
			const uploadFiles = uploadIds
				.map((u) => this.uploads.get(u))
				.filter((u): u is { name: string; size: number; uri: string } => !!u)
				.map((u) => ({ uri: u.uri, name: u.name }));
			await this.client.prompt(id, text, files, skills, uploadFiles);
			for (const u of uploadIds) {
				const ref = this.uploads.get(u);
				this.uploads.delete(u);
				if (ref) {
					void vscode.workspace.fs.delete(vscode.Uri.parse(ref.uri)).then(undefined, () => undefined);
				}
			}
		} catch (err: any) {
			this.patch({ busy: false, error: { message: err.message || String(err) } });
		}
	}

	private async listDir(queryId: number): Promise<void> {
		if (!this.client) {
			return;
		}
		try {
			const res = await this.client.listDir();
			const items: FileEntry[] = (res.data || [])
				.filter((f) => f.type === 'file')
				.slice(0, 30)
				.map((f) => ({ path: f.path, type: f.type }));
			this.push({ type: 'files', queryId, items });
		} catch {
			this.push({ type: 'files', queryId, items: [] });
		}
	}

	/** Copy picked files into the extension's storage and hand the webview a ref. */
	private async pickUpload(): Promise<void> {
		const picked = await vscode.window.showOpenDialog({
			canSelectMany: true,
			openLabel: 'Attach',
			filters: {
				Images: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'],
				Documents: ['pdf', 'md', 'txt', 'json', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'log', 'yaml', 'yml'],
				All: ['*'],
			},
		});
		if (!picked?.length) {
			return;
		}
		const dir = this.uploadDir();
		await vscode.workspace.fs.createDirectory(dir);
		for (const file of picked) {
			const id = `up_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
			const name = path.basename(file.fsPath);
			const target = vscode.Uri.joinPath(dir, `${id}_${name}`);
			try {
				const data = await vscode.workspace.fs.readFile(file);
				await vscode.workspace.fs.writeFile(target, data);
				this.uploads.set(id, { name, size: data.byteLength, uri: target.toString() });
				this.push({ type: 'upload', upload: { id, name, size: data.byteLength } });
			} catch (err: any) {
				this.patch({ error: { message: `Could not attach ${name}: ${err.message || err}` } });
			}
		}
	}

	private uploadDir(): vscode.Uri {
		return vscode.Uri.file(path.join(os.tmpdir(), 'opencode-vscode-uploads'));
	}

	/** Save a clipboard image (data URL) next to other uploads and queue it. */
	private async savePastedImage(dataUrl: string, name?: string): Promise<void> {
		const match = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl);
		if (!match) {
			return;
		}
		const mime = match[1];
		const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
		const id = `up_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
		const fileName = name || `pasted-${Date.now()}.${ext}`;
		const dir = this.uploadDir();
		const target = vscode.Uri.joinPath(dir, `${id}_${fileName}`);
		try {
			await vscode.workspace.fs.createDirectory(dir);
			const data = Buffer.from(match[2], 'base64');
			await vscode.workspace.fs.writeFile(target, data);
			this.uploads.set(id, { name: fileName, size: data.byteLength, uri: target.toString() });
			this.push({ type: 'upload', upload: { id, name: fileName, size: data.byteLength } });
		} catch (err: any) {
			this.patch({ error: { message: `Could not paste image: ${err.message || err}` } });
		}
	}

	private async findFiles(queryId: number, query: string): Promise<void> {
		if (!this.client) {
			return;
		}
		try {
			const res = await this.client.findFiles(query);
			const items: FileEntry[] = (res.data || [])
				.filter((f) => f.type === 'file')
				.slice(0, 20)
				.map((f) => ({ path: f.path, type: f.type }));
			this.push({ type: 'files', queryId, items });
		} catch {
			this.push({ type: 'files', queryId, items: [] });
		}
	}

	private directory(): string {
		return this.client?.directory ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
	}

	async attachSelection(): Promise<void> {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			return;
		}
		const chip: ContextChip = {
			path: vscode.workspace.asRelativePath(editor.document.uri, false),
			name: path.basename(editor.document.uri.fsPath),
			start: editor.selection.start.line + 1,
			end: editor.selection.end.line + 1,
		};
		this.push({ type: 'chip', chip });
		await vscode.commands.executeCommand('opencode.chat.focus');
	}

	private async openFile(pathOrRel: string, line?: number): Promise<void> {
		const abs = path.isAbsolute(pathOrRel) ? pathOrRel : path.join(this.directory(), pathOrRel);
		const uri = vscode.Uri.file(abs);
		const pos = line ? new vscode.Position(Math.max(0, line - 1), 0) : undefined;
		await vscode.window.showTextDocument(uri, pos ? { selection: new vscode.Range(pos, pos) } : undefined);
	}

	private async openConfig(): Promise<void> {
		const folder = this.directory();
		const candidates = [vscode.Uri.joinPath(vscode.Uri.file(folder), 'opencode.json'), vscode.Uri.joinPath(vscode.Uri.file(process.env.HOME || ''), '.config', 'opencode', 'opencode.json')];
		for (const uri of candidates) {
			try {
				await vscode.workspace.fs.stat(uri);
				await vscode.window.showTextDocument(uri);
				return;
			} catch {
				// try next
			}
		}
		const target = candidates[0];
		await vscode.workspace.fs.writeFile(target, Buffer.from('{\n  "$schema": "https://opencode.ai/config.json"\n}\n', 'utf8'));
		await vscode.window.showTextDocument(target);
	}

	dispose(): void {
		this.unsubscribe?.();
		this.server?.dispose();
	}
}
