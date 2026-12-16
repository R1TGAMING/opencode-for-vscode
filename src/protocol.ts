// Shared types between extension host and webview. Must stay vscode-free.

export type Mode = 'ask' | 'auto';

export interface ModelRef {
	id: string;
	providerID: string;
	variant?: string;
}

export interface ModelInfo {
	id: string;
	modelID: string;
	providerID: string;
	name: string;
	variants?: { id: string }[];
}

export interface AgentInfo {
	id: string;
	name: string;
	mode: string;
	hidden: boolean;
}

export interface SessionInfo {
	id: string;
	title?: string;
	time: { created: number; updated: number };
}

export interface ContextChip {
	path: string;
	name: string;
	start?: number;
	end?: number;
}

export interface TextItem {
	key: string;
	kind: 'text';
	text: string;
}

export interface ReasoningItem {
	key: string;
	kind: 'reasoning';
	text: string;
}

export interface ToolItem {
	key: string;
	kind: 'tool';
	id: string;
	name: string;
	input?: any;
	inputText?: string;
	output?: string;
	status: 'running' | 'done' | 'error';
	error?: string;
}

export type Item = TextItem | ReasoningItem | ToolItem;

export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant';
	time: number;
	text?: string;
	chips?: ContextChip[];
	skills?: string[];
	items?: Item[];
	tokens?: { input: number; output: number };
}

export interface PermissionRequest {
	id: string;
	sessionID: string;
	action: string;
	resources: string[];
	message?: string;
}

export interface FormOption {
	value: string;
	label: string;
	description?: string;
}

export interface FormField {
	key: string;
	title?: string;
	description?: string;
	type: 'string' | 'number' | 'integer' | 'boolean' | 'multiselect' | 'external';
	options?: FormOption[];
	custom?: boolean;
	default?: unknown;
	required?: boolean;
}

/** Pending form from the server (the question tool renders as one). */
export interface QuestionForm {
	id: string;
	sessionID: string;
	title: string;
	fields: FormField[];
}

export interface SessionState {
	id: string;
	title?: string;
	agent?: string;
	model?: ModelRef;
}

export interface UiError {
	message: string;
	action?: 'settings' | 'retry';
}

export interface UiState {
	connected: boolean;
	port: number | null;
	session: SessionState | null;
	sessions: SessionInfo[];
	agents: AgentInfo[];
	models: ModelInfo[];
	mode: Mode;
	busy: boolean;
	messages: ChatMessage[];
	permissions: PermissionRequest[];
	forms: QuestionForm[];
	activeFile: string | null;
	skills: SkillEntry[];
	mcp: McpEntry[];
	error: UiError | null;
}

export interface FileEntry {
	path: string;
	type: 'file' | 'directory';
}

export interface SkillEntry {
	id: string;
	name: string;
	description?: string;
}

export interface UploadRef {
	id: string;
	name: string;
	size: number;
}

export interface McpEntry {
	name: string;
	status: 'connected' | 'pending' | 'disabled' | 'failed' | 'needs_auth' | string;
	error?: string;
}

export type HostMessage =
	| { type: 'state'; state: Partial<UiState> }
	| { type: 'message'; message: ChatMessage }
	| { type: 'delta'; messageID: string; key: string; kind: 'text' | 'reasoning'; text: string }
	| { type: 'item'; messageID: string; key: string; item: Item }
	| { type: 'files'; queryId: number; items: FileEntry[] }
	| { type: 'chip'; chip: ContextChip }
	| { type: 'upload'; upload: UploadRef };

export type WebviewMessage =
	| { type: 'ready' }
	| { type: 'prompt'; text: string; chips: ContextChip[]; skills?: string[]; uploads?: string[] }
	| { type: 'pickUpload' }
	| { type: 'pasteImage'; dataUrl: string; name?: string }
	| { type: 'abort' }
	| { type: 'newSession' }
	| { type: 'switchSession'; sessionID: string }
	| { type: 'switchAgent'; agent: string }
	| { type: 'switchModel'; model: ModelRef }
	| { type: 'mode'; mode: Mode }
	| { type: 'permissionReply'; requestID: string; decision: 'once' | 'always' | 'reject' }
	| { type: 'formReply'; formID: string; answer: Record<string, unknown>; cancel?: boolean }
	| { type: 'openFile'; path: string; line?: number }
	| { type: 'findFiles'; queryId: number; query: string }
	| { type: 'listDir'; queryId: number }
	| { type: 'refreshMcp' }
	| { type: 'dismissError' }
	| { type: 'openConfig' }
	| { type: 'openInEditor' }
	| { type: 'hide' }
	| { type: 'configure' }
	| { type: 'retry' };
