// Unit checks for pure payload normalization. Run: npm run test:unit
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ensureMessage, fileChip, isChatModel, toChatMessage, upsertItem } from './normalize';

test('user message keeps chips with line ranges', () => {
	const m = toChatMessage({
		id: 'u1',
		type: 'user',
		time: { created: 5 },
		text: 'hi',
		files: [{ name: 'a.ts', source: { type: 'uri', uri: 'file:///w/a.ts?start=10&end=25' } }],
	});
	assert.equal(m?.role, 'user');
	assert.deepEqual(m?.chips, [{ path: '/w/a.ts', name: 'a.ts', start: 10, end: 25 }]);
});

test('user message keeps attached skills', () => {
	const m = toChatMessage({
		id: 'u2',
		type: 'user',
		time: { created: 1 },
		text: 'go',
		files: [],
		skills: [{ id: 'caveman', name: 'caveman' }, { id: 'tdd' }],
	});
	assert.deepEqual(m?.skills, ['caveman', 'tdd']);
});

test('file chip without range', () => {
	assert.deepEqual(fileChip({ name: 'b.ts', source: { uri: 'file:///w/b.ts' } }), {
		path: '/w/b.ts',
		name: 'b.ts',
		start: undefined,
		end: undefined,
	});
});

test('assistant message maps text, reasoning and tool parts', () => {
	const m = toChatMessage({
		id: 'a1',
		type: 'assistant',
		time: { created: 1 },
		content: [
			{ type: 'reasoning', text: 'think' },
			{ type: 'text', text: 'hello' },
			{
				type: 'tool',
				id: 't1',
				name: 'read',
				state: { status: 'completed', input: { path: '/x' }, content: [{ type: 'text', text: 'out' }] },
			},
			{ type: 'tool', id: 't2', name: 'bash', state: { status: 'error', input: {}, error: { message: 'boom' } } },
		],
	});
	assert.equal(m?.items?.length, 4);
	assert.equal(m?.items?.[2].kind, 'tool');
	assert.equal((m?.items?.[2] as any).output, 'out');
	assert.equal((m?.items?.[3] as any).status, 'error');
	assert.equal((m?.items?.[3] as any).error, 'boom');
});

test('text and reasoning keys do not collide', () => {
	const m = toChatMessage({ id: 'a2', type: 'assistant', time: { created: 1 }, content: [{ type: 'reasoning', text: 'r' }, { type: 'text', text: 't' }] });
	assert.deepEqual(m?.items?.map((i) => i.key), ['reasoning:0', 'text:0']);
});

test('assistant message maps token usage', () => {
	const m = toChatMessage({
		id: 'a3',
		type: 'assistant',
		time: { created: 1 },
		content: [{ type: 'text', text: 'hi' }],
		tokens: { input: 61935, output: 7, reasoning: 0, cache: { read: 384, write: 0 } },
	});
	assert.deepEqual(m?.tokens, { input: 61935, output: 7 });
});

test('chat model without type passes via text output capability', () => {
	assert.equal(isChatModel({ enabled: true, capabilities: { output: ['text'] } }), true);
	assert.equal(isChatModel({ enabled: false, type: 'chat' }), false);
	assert.equal(isChatModel({ enabled: true, capabilities: { output: ['image'] } }), false);
});

test('upsertItem inserts once then replaces in place', () => {
	const messages: any[] = [];
	ensureMessage(messages, 'a1');
	upsertItem(messages, 'a1', { key: 'text:0', kind: 'text', text: 'a' });
	upsertItem(messages, 'a1', { key: 'text:0', kind: 'text', text: 'b' });
	assert.equal(messages.length, 1);
	assert.equal(messages[0].items.length, 1);
	assert.equal(messages[0].items[0].text, 'b');
});
