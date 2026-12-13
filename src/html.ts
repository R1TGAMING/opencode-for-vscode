// Shared HTML shell for both the sidebar view and the popped-out editor tab.
import * as vscode from 'vscode';

export function renderHtml(webview: vscode.Webview, extensionUri: vscode.Uri, mediaPath: string): string {
	const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'webview.js'));
	const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'webview.css'));
	const nonce = Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)]).join('');
	return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; font-src ${webview.cspSource};" />
<link rel="stylesheet" href="${styleUri}" />
<title>OpenCode</title>
</head>
<body>
<div id="app" data-media="${mediaPath}"></div>
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
