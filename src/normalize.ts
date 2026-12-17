// Pure helpers: server payloads -> UI model. No vscode import so it is testable in plain node.
import type { ChatMessage, ContextChip, Item } from './protocol';

export function contentText(content: any): string | undefined {
	if (!Array.isArray(content)) {
		return undefined;
	}
	const parts = content.map((c: any) => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean);
	return parts.length ? parts.join('\n') : undefined;
}

function tokensOf(m: any): { input: number; output: number } | undefined {
	if (!m?.tokens) {
		return undefined;
	}
	return { input: Number(m.tokens.input) || 0, output: Number(m.tokens.output) || 0 };
}

export function isChatModel(m: any): boolean {
	// Some providers omit `type`; fall back to the text-output capability.
	return Boolean(m?.enabled && (m.type === 'chat' || m.capabilities?.output?.includes('text')));
}

export function fileChip(f: any): ContextChip {
	const uri: string = f?.source?.uri || '';
	const [base, query] = uri.split('?');
	let p = base.replace(/^file:\/\//, '');
	try {
		p = decodeURIComponent(p);
	} catch {
		// keep raw path
	}
	const params = new URLSearchParams(query || '');
	const start = params.get('start') ? Number(params.get('start')) : undefined;
	const end = params.get('end') ? Number(params.get('end')) : undefined;
	return { path: p, name: f?.name || p.split('/').pop() || p, start, end };
}

export function toChatMessage(m: any): ChatMessage | undefined {
	if (!m || typeof m !== 'object') {
		return undefined;
	}
	if (m.type === 'user') {
		return {
			id: m.id,
			role: 'user',
			time: m.time?.created ?? Date.now(),
			text: m.text || '',
			chips: Array.isArray(m.files) ? m.files.map(fileChip) : [],
			skills: Array.isArray(m.skills) ? m.skills.map((s: any) => s.id).filter(Boolean) : [],
		};
	}
	if (m.type === 'assistant') {
		const items: Item[] = [];
		// Event ordinals count per kind, so keys must be per kind too.
		let textN = 0;
		let reasoningN = 0;
		(Array.isArray(m.content) ? m.content : []).forEach((p: any) => {
			if (p.type === 'text' && p.text) {
				items.push({ key: `text:${textN++}`, kind: 'text', text: p.text });
			} else if (p.type === 'reasoning' && p.text) {
				items.push({ key: `reasoning:${reasoningN++}`, kind: 'reasoning', text: p.text });
			} else if (p.type === 'tool') {
				const state = p.state || {};
				const status = state.status === 'error' ? 'error' : state.status === 'completed' ? 'done' : 'running';
				items.push({
					key: `tool:${p.id}`,
					kind: 'tool',
					id: String(p.id),
					name: p.name || 'tool',
					input: state.input,
					output: contentText(state.content),
					status,
					error: state.error?.message,
				});
			}
		});
		return { id: m.id, role: 'assistant', time: m.time?.created ?? Date.now(), items, tokens: tokensOf(m) };
	}
	return undefined;
}

export function ensureMessage(messages: ChatMessage[], id: string): ChatMessage {
	let m = messages.find((x) => x.id === id);
	if (!m) {
		m = { id, role: 'assistant', time: Date.now(), items: [] };
		messages.push(m);
	}
	if (!m.items) {
		m.items = [];
	}
	return m;
}

export function upsertItem(messages: ChatMessage[], messageID: string, item: Item): ChatMessage {
	const m = ensureMessage(messages, messageID);
	const i = m.items!.findIndex((x) => x.key === item.key);
	if (i >= 0) {
		m.items![i] = item;
	} else {
		m.items!.push(item);
	}
	return m;
}
