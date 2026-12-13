import * as vscode from 'vscode';
import { ChatController } from './controller';
import { renderHtml } from './html';
import { WebviewMessage } from './protocol';

/** Sidebar webview view. */
export class ChatViewProvider implements vscode.WebviewViewProvider {
	private view?: vscode.WebviewView;

	constructor(
		private readonly extensionUri: vscode.Uri,
		private readonly controller: ChatController,
	) {}

	resolveWebviewView(view: vscode.WebviewView): void {
		this.view = view;
		try {
			view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')] };
			view.webview.html = renderHtml(view.webview, this.extensionUri, 'sidebar');
			const sink = {
				post: (m: unknown) => void view.webview.postMessage(m),
			};
			const sub = this.controller.attach(sink);
			view.webview.onDidReceiveMessage((msg: WebviewMessage) => void this.controller.handle(msg));
			view.onDidDispose(() => sub.dispose());
		} catch (err) {
			view.webview.html = `<pre style="white-space:pre-wrap">OpenCode failed to load:\n${String(err)}</pre>`;
		}
	}

	focus(): void {
		this.view?.show?.(true);
		this.view?.webview.postMessage({ type: 'focus' });
	}
}
