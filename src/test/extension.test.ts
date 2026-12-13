import * as assert from 'assert';
import * as vscode from 'vscode';

suite('OpenCode extension', () => {
	test('registers chat commands', async () => {
		const ext = vscode.extensions.getExtension('opencode.opencode-for-vscode');
		assert.ok(ext, 'extension should be discoverable');
		await ext!.activate();
		const commands = await vscode.commands.getCommands(true);
		for (const id of ['opencode.openInEditorTab', 'opencode.addSelectionToChat', 'opencode.chat.focus']) {
			assert.ok(commands.includes(id), `${id} should be registered`);
		}
	});
});
