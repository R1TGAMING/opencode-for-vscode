import * as vscode from 'vscode';
import { ChatController } from './controller';
import { renderHtml } from './html';
import { WebviewMessage } from './protocol';

/** Popped-out chat in an editor tab, synced through the same controller. */
export class ChatPanel {
	private static current: ChatPanel | undefined;

	static createOrShow(extensionUri: vscode.Uri, controller: ChatController, output: vscode.OutputChannel): void {
		if (ChatPanel.current) {
			ChatPanel.current.panel.reveal(vscode.ViewColumn.Beside);
			return;
		}
		const panel = vscode.window.createWebviewPanel('opencode.chatPanel', 'OpenCode', vscode.ViewColumn.Beside, {
			enableScripts: true,
			retainContextWhenHidden: true,
			localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
		});
		ChatPanel.current = new ChatPanel(panel, extensionUri, controller, output);
	}

	private constructor(
		private readonly panel: vscode.WebviewPanel,
		extensionUri: vscode.Uri,
		controller: ChatController,
		_output: vscode.OutputChannel,
	) {
		this.panel.webview.html = renderHtml(this.panel.webview, extensionUri, 'panel');
		const sink = { post: (m: unknown) => void panel.webview.postMessage(m) };
		const sub = controller.attach(sink);
		this.panel.webview.onDidReceiveMessage((msg: WebviewMessage) => void controller.handle(msg));
		this.panel.onDidDispose(() => {
			sub.dispose();
			ChatPanel.current = undefined;
		});
	}
}
