// Thin REST + SSE client for the opencode v2 HTTP API.
import { basicAuth, ServerHandle } from './server';

export interface FileAttachment {
	uri: string;
	name?: string;
}

export class OpenCodeClient {
	constructor(private readonly handle: ServerHandle, readonly directory: string) {}

	private get headers(): Record<string, string> {
		return { Authorization: basicAuth(this.handle.password), 'content-type': 'application/json' };
	}

	private url(path: string): string {
		const u = new URL(this.handle.baseUrl + path);
		u.searchParams.set('location[directory]', this.directory);
		return u.toString();
	}

	async get<T = any>(path: string): Promise<T> {
		const res = await fetch(this.url(path), { headers: this.headers });
		if (!res.ok) {
			throw new Error(`${path} -> ${res.status} ${await res.text()}`);
		}
		return (await res.json()) as T;
	}

	async patch<T = any>(path: string, body: unknown): Promise<T | undefined> {
		const res = await fetch(this.url(path), {
			method: 'PATCH',
			headers: this.headers,
			body: JSON.stringify(body),
		});
		if (!res.ok) {
			throw new Error(`${path} -> ${res.status} ${await res.text()}`);
		}
		const text = await res.text();
		return text ? (JSON.parse(text) as T) : undefined;
	}

	async post<T = any>(path: string, body?: unknown): Promise<T | undefined> {
		const res = await fetch(this.url(path), {
			method: 'POST',
			headers: this.headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		if (!res.ok) {
			throw new Error(`${path} -> ${res.status} ${await res.text()}`);
		}
		if (res.status === 204) {
			return undefined;
		}
		const text = await res.text();
		return text ? (JSON.parse(text) as T) : undefined;
	}

	// ---- domain helpers ----

	renameSession(id: string, title: string) {
		return this.patch(`/api/session/${id}`, { title });
	}
	listSessions() {
		return this.get<{ data: any[] }>(`/api/session?limit=50&parentID=null&directory=${encodeURIComponent(this.directory)}`);
	}
	createSession(body: Record<string, unknown>) {
		return this.post<{ data: any }>('/api/session', { ...body, location: { directory: this.directory } });
	}
	sessionMessages(id: string) {
		return this.get<{ data: any[] }>(`/api/session/${id}/message?order=asc&limit=200`);
	}
	prompt(id: string, text: string, files: FileAttachment[], skills: string[] = [], uploads: FileAttachment[] = []) {
		return this.post(`/api/session/${id}/prompt`, {
			text,
			files: [...files, ...uploads].map((f) => ({ uri: f.uri, name: f.name })),
			skills: skills.map((id) => ({ id })),
			resume: true,
		});
	}
	interrupt(id: string) {
		return this.post(`/api/session/${id}/interrupt`);
	}
	switchAgent(id: string, agent: string) {
		return this.post(`/api/session/${id}/agent`, { agent });
	}
	switchModel(id: string, model: { id: string; providerID: string; variant?: string }) {
		return this.post(`/api/session/${id}/model`, { model });
	}
	listAgents() {
		return this.get<{ data: any[] }>('/api/agent');
	}
	listSkills() {
		return this.get<{ data: any[] }>('/api/skill');
	}
	listMcp() {
		return this.get<{ data: any[] }>('/api/mcp');
	}
	listDir() {
		return this.get<{ data: any[] }>('/api/fs/list');
	}
	listModels() {
		return this.get<{ data: any[] }>('/api/model');
	}
	defaultModel() {
		return this.get<{ data: any }>('/api/model/default');
	}
	findFiles(query: string) {
		const u = new URL(this.handle.baseUrl + '/api/fs/find');
		u.searchParams.set('location[directory]', this.directory);
		u.searchParams.set('query', query);
		u.searchParams.set('type', 'file');
		u.searchParams.set('limit', '30');
		return fetch(u.toString(), { headers: this.headers }).then((r) => (r.ok ? (r.json() as Promise<{ data: any[] }>) : { data: [] }));
	}
	listPermissions() {
		return this.get<{ data: any[] }>('/api/permission/request');
	}
	replyPermission(sessionID: string, requestID: string, decision: 'once' | 'always' | 'reject') {
		return this.post(`/api/session/${sessionID}/permission/${requestID}/reply`, { decision });
	}
	listForms(sessionID: string) {
		return this.get<{ data: any[] }>(`/api/session/${sessionID}/form`);
	}
	replyForm(sessionID: string, formID: string, answer: Record<string, unknown>) {
		return this.post(`/api/session/${sessionID}/form/${formID}/reply`, { answer });
	}
	cancelForm(sessionID: string, formID: string) {
		return fetch(this.url(`/api/session/${sessionID}/form/${formID}`), {
			method: 'DELETE',
			headers: this.headers,
		}).then(() => undefined);
	}

	/** Subscribe to the SSE stream. Returns an abort function. */
	subscribe(onEvent: (event: any) => void, onClose: () => void): () => void {
		const controller = new AbortController();
		const run = async () => {
			const res = await fetch(this.handle.baseUrl + '/api/event', {
				headers: { Authorization: basicAuth(this.handle.password) },
				signal: controller.signal,
			});
			if (!res.ok || !res.body) {
				throw new Error(`event stream ${res.status}`);
			}
			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = '';
			for (;;) {
				const { value, done } = await reader.read();
				if (done) {
					break;
				}
				buffer += decoder.decode(value, { stream: true });
				let idx: number;
				while ((idx = buffer.indexOf('\n\n')) >= 0) {
					const chunk = buffer.slice(0, idx);
					buffer = buffer.slice(idx + 2);
					const line = chunk.split('\n').find((l) => l.startsWith('data: '));
					if (!line) {
						continue;
					}
					try {
						onEvent(JSON.parse(line.slice(6)));
					} catch {
						// ignore malformed frame
					}
				}
			}
		};
		run().catch((err) => {
			if (!controller.signal.aborted) {
				onClose();
				console.error('SSE closed:', err);
			}
		});
		return () => controller.abort();
	}
}
