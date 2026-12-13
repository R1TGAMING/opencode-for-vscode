import * as vscode from 'vscode';
import { ChatController } from './controller';
import { ChatPanel } from './panel';
import { ChatViewProvider } from './view';

let controller: ChatController | undefined;
let viewProvider: ChatViewProvider | undefined;

export function activate(context: vscode.ExtensionContext) {
	const output = vscode.window.createOutputChannel('OpenCode');
	controller = new ChatController(output);
	viewProvider = new ChatViewProvider(context.extensionUri, controller);

	const trackActive = () => {
		const editor = vscode.window.activeTextEditor;
		const isFile = editor && editor.document.uri.scheme === 'file';
		controller?.setActiveFile(isFile ? vscode.workspace.asRelativePath(editor!.document.uri, false) : null);
	};

	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider('opencode.chat', viewProvider, { webviewOptions: { retainContextWhenHidden: true } }),
		vscode.commands.registerCommand('opencode.openInEditorTab', () => ChatPanel.createOrShow(context.extensionUri, controller!, output)),
		vscode.commands.registerCommand('opencode.chat.focus', async () => {
			await vscode.commands.executeCommand('workbench.view.extension.opencode-sidebar');
			viewProvider?.focus();
		}),
		vscode.commands.registerCommand('opencode.addSelectionToChat', () => controller!.attachSelection()),
		vscode.window.onDidChangeActiveTextEditor(trackActive),
		output,
	);
	trackActive();
}

export function deactivate() {
	controller?.dispose();
}
