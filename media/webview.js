// @ts-check
// Webview UI. Plain DOM, no framework. Talks to the extension host through postMessage.
(function () {
	const vscode = acquireVsCodeApi();
	const app = document.getElementById('app');
	const isPanel = app.dataset.media === 'panel';

	/** @type {any} */
	let state = {
		connected: false,
		port: null,
		session: null,
		sessions: [],
		agents: [],
		models: [],
		skills: [],
		mcp: [],
		mode: 'ask',
		busy: false,
		messages: [],
		permissions: [],
		forms: [],
		activeFile: null,
		error: null,
	};
	/** @type {Array<{path:string,name:string,start?:number,end?:number}>} */
	let chips = [];
	let inputText = '';
	let mention = { open: false, kind: 'file', query: '', items: [], index: 0, queryId: 0, start: 0 };
	let panelKind = null; // 'mcp' | 'model'
	let modelQuery = '';
	/** @type {string[]} */
	let skills = [];
	/** @type {Array<{id:string,name:string,size:number}>} */
	let uploads = [];
	let dragging = false;
	const seenDeltas = new Map();

	const esc = (s) =>
		String(s ?? '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');

	function h(html) {
		const t = document.createElement('template');
		t.innerHTML = html.trim();
		return t.content.firstElementChild;
	}

	// ---------- markdown-ish ----------

	function renderMarkdown(text) {
		const parts = [];
		const fence = /```(\w*)\n([\s\S]*?)```/g;
		let last = 0;
		let m;
		while ((m = fence.exec(text))) {
			parts.push({ t: 'text', v: text.slice(last, m.index) });
			parts.push({ t: 'code', lang: m[1], v: m[2] });
			last = m.index + m[0].length;
		}
		parts.push({ t: 'text', v: text.slice(last) });
		return parts
			.map((p) => {
				if (p.t === 'code') {
					const blockId = 'c' + Math.random().toString(36).slice(2);
					return `<div class="code-block"><div class="code-head"><span>${esc(p.lang || 'text')}</span><button class="copy" data-copy="${blockId}">Copy</button></div><pre id="${blockId}">${esc(p.v)}</pre></div>`;
				}
				return inlineMd(p.v);
			})
			.join('');
	}

	function inlineMd(s) {
		let out = esc(s);
		out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
		out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
		out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2">$1</a>');
		return out.replace(/\n{3,}/g, '\n\n').replace(/\n/g, '<br/>');
	}

	// ---------- render ----------

	function render() {
		if (!state.connected && state.error) {
			app.innerHTML = '';
			app.appendChild(renderError());
			return;
		}
		app.innerHTML = '';
		app.appendChild(renderSubHeader());
		const scroll = h(`<div class="scroll" id="scroll"></div>`);
		if (!state.messages.length) {
			scroll.appendChild(renderEmpty());
		} else {
			for (const msg of state.messages) {
				scroll.appendChild(msg.role === 'user' ? renderUser(msg) : renderAssistant(msg));
			}
			for (const perm of state.permissions) {
				scroll.appendChild(renderPermission(perm));
			}
			// Between sending a prompt and the first streamed token there is nothing to
			// render, so show the work happening where the reply will appear. Keyed on the
			// last message, not on "any assistant exists", so later turns still load.
			const last = state.messages[state.messages.length - 1];
			if (state.busy && last && last.role === 'user') {
				scroll.appendChild(renderBusy());
			}
		}
		// A pending question can arrive before the timeline has any message.
		for (const form of state.forms || []) {
			scroll.appendChild(renderForm(form));
		}
		if (state.error) {
			scroll.appendChild(renderErrorBanner());
		}
		app.appendChild(scroll);
		app.appendChild(renderComposer());
		app.appendChild(h(`<div class="mcp-backdrop" id="mcpBackdrop" hidden></div>`));
		app.appendChild(h(`<div class="mcp-pop" id="mcpPop" hidden></div>`));
		requestAnimationFrame(() => {
			const backdrop = document.getElementById('mcpBackdrop');
			if (backdrop) {
				backdrop.onclick = () => closePanel();
			}
		});
		if (panelKind) {
			const pop = document.getElementById('mcpPop');
			const backdrop = document.getElementById('mcpBackdrop');
			if (backdrop) {
				backdrop.hidden = false;
			}
			if (pop) {
				pop.hidden = false;
				pop.classList.add('mcp-card');
				drawPanel(pop);
			}
		}
		requestAnimationFrame(() => {
			const s = document.getElementById('scroll');
			if (s) {
				s.scrollTop = s.scrollHeight;
			}
		});
	}

	function renderTopBar() {
		return h(`<div class="topbar"></div>`);
	}

	function renderSubHeader() {
		const title = state.session?.title || 'Untitled';
		const dot = state.connected ? 'ok' : 'off';
		return h(`<div class="subhead">
			<span class="dot ${dot}"></span>
			<span class="port">${state.port ? ':' + state.port : ''}</span>
			<span class="sess-title">${esc(title)}</span>
			<div class="sub-actions">
				${isPanel ? '' : '<button class="icon" data-msg="openInEditor" title="Open in editor tab">&#x26F6;</button>'}
				<button class="icon" data-msg="openConfig" title="Open opencode.json">&#x2699;</button>
				<button class="icon" id="historyBtn" data-popover-anchor title="Session history">&#x1F551;</button>
				<button class="icon" data-msg="newSession" title="New session">+</button>
			</div>
		</div>`);
	}

	function renderError() {
		const action = state.error?.action === 'settings' ? 'configure' : 'retry';
		const label = action === 'configure' ? 'Set opencode.binaryPath' : 'Retry';
		return h(`<div class="error-view">
			<div class="error-card">
				<div class="error-title">OpenCode server unavailable</div>
				<div class="error-body">${esc(state.error?.message || 'Unknown error')}</div>
				<button class="btn primary" data-msg="${action}">${label}</button>
			</div>
		</div>`);
	}

	// Runtime failures (server down after start, failed turn, token limit) render in
	// the timeline so the composer stays usable.
	function renderErrorBanner() {
		const msg = state.error?.message || 'Unknown error';
		const limit = /token|context length|too many|limit exceeded|quota/i.test(msg);
		return h(`<div class="err-banner">
			<div class="err-head"><span>! ${limit ? 'Token limit reached' : 'Error'}</span><button class="icon" data-msg="dismissError" title="Dismiss">&#x2715;</button></div>
			<div class="err-body">${esc(msg)}</div>
		</div>`);
	}

	function renderEmpty() {
		return h(`<div class="empty">
			<div class="emblem"><svg viewBox="0 0 240 300" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
				<g clip-path="url(#ocClip)"><mask id="ocMask" style="mask-type:luminance" maskUnits="userSpaceOnUse" x="0" y="0" width="240" height="300"><path d="M240 0H0V300H240V0Z" fill="white"/></mask>
				<g mask="url(#ocMask)"><path d="M180 240H60V120H180V240Z" fill="#4B4B4B"/><path d="M180 60H60V240H180V60ZM240 300H0V0H240V300Z" fill="#EEEEEE"/></g></g>
				<defs><clipPath id="ocClip"><rect width="240" height="300" fill="white"/></clipPath></defs>
			</svg></div>
			<div class="wordmark">OpenCode</div>
			<div class="tagline">Ready to code?<br/>Let's write something worth deploying.</div>
			${state.mode === 'auto'
				? '<div class="mode-card"><div class="mode-head"><span>&#x26A1; Auto mode is enabled</span><button class="icon" data-msg="setAsk">&#x2715;</button></div><div class="mode-body">Tool calls run without asking. Switch to Ask to review each command and edit first.</div><button class="link" data-msg="openConfig">Configure opencode.json</button></div>'
				: '<div class="mode-card"><div class="mode-head"><span>Ask mode is active</span><button class="icon" data-msg="setAuto">&#x2715;</button></div><div class="mode-body">OpenCode will pause for your approval before running commands or editing files.</div><button class="link" data-msg="openConfig">Configure opencode.json</button></div>'}
			<button class="starter" data-prompt="Explain this codebase's architecture">Explain this codebase's architecture</button>
			<button class="starter" data-prompt="Find and fix any bugs in the current file">Find and fix any bugs in the current file</button>
			<button class="starter" data-prompt="Write a summary of the changes in this repo">Write a summary of the changes in this repo</button>
		</div>`);
	}

	function chipHtml(c) {
		const label = c.start ? `${c.name}#L${c.start}-${c.end ?? c.start}` : c.name;
		return `<span class="chip"><span class="chip-label">&lt;/&gt; ${esc(label)}</span></span>`;
	}

	function skillChipHtml(id) {
		return `<span class="chip skill-chip"><span class="chip-label">/${esc(id)}</span></span>`;
	}

	function renderBusy() {
		return h(`<div class="node assistant busy-node">
			<div class="busy-row"><span class="spinner"></span></div>
		</div>`);
	}

	function renderUser(msg) {
		const time = new Date(msg.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
		return h(`<div class="node user">
			<div class="user-time">${esc(time)}</div>
			<div class="user-card">
				${(msg.chips && msg.chips.length) || (msg.skills && msg.skills.length) ? `<div class="chips">${(msg.skills || []).map(skillChipHtml).join('')}${(msg.chips || []).map(chipHtml).join('')}</div>` : ''}
				<div class="user-text">${inlineMd(msg.text || '')}</div>
			</div>
		</div>`);
	}

	function fmtTokens(n) {
		return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n);
	}

	function renderAssistant(msg) {
		const items = msg.items || [];
		const time = new Date(msg.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
		const tok = msg.tokens ? `${fmtTokens(msg.tokens.input)} in &middot; ${fmtTokens(msg.tokens.output)} out` : '';
		const el = h(`<div class="node assistant" data-mid="${esc(msg.id)}">
			<div class="msg-meta"><span>${esc(time)}</span>${tok ? `<span class="msg-tok">${tok}</span>` : ''}</div>
			${items.map(renderItem).join('')}
		</div>`);
		// Seed delta buffers so a later stream continues after a full re-render.
		for (const item of items) {
			if (item.kind === 'text') {
				const prose = el.querySelector(`.prose[data-key="${CSS.escape(item.key)}"]`);
				if (prose) {
					prose.dataset.raw = item.text || '';
				}
			} else if (item.kind === 'reasoning') {
				const body = el.querySelector(`.reasoning[data-key="${CSS.escape(item.key)}"] .reason-body`);
				if (body) {
					body.dataset.raw = item.text || '';
				}
			}
		}
		return el;
	}

	function esc2(s) {
		return String(s).replace(/"/g, '&quot;');
	}

	function renderItem(item) {
		if (item.kind === 'reasoning') {
			return `<details class="reasoning" data-key="${esc2(item.key)}"><summary><span class="dot muted"></span><span class="lbl">Thinking</span><span class="chev">&#x203A;</span></summary><div class="reason-body">${esc(item.text)}</div></details>`;
		}
		if (item.kind === 'tool') {
			const target = toolTarget(item);
			// Finished tools show their result by default; only in-flight calls stay folded.
			const open = item.status !== 'running' ? ' open' : '';
			return `<details class="tool ${item.status}" data-key="${esc2(item.key)}"${open}>
				<summary><span class="dot ${item.status === 'running' ? 'pulse' : ''}"></span><span class="tool-name">${esc(item.name)}</span><span class="tool-target">${esc(target)}</span><span class="chev">&#x203A;</span></summary>
				<div class="tool-body">
					<div class="io"><span class="io-lbl">IN</span><pre>${esc(JSON.stringify(item.input ?? item.inputText ?? {}, null, 2))}</pre></div>
					${item.output ? `<div class="io"><span class="io-lbl">OUT</span><pre>${esc(item.output)}</pre></div>` : ''}
					${item.error ? `<div class="io error"><span class="io-lbl">ERROR</span><pre>${esc(item.error)}</pre></div>` : ''}
				</div>
			</details>`;
		}
		const opened = item.streaming ? ' data-streaming="1"' : '';
		return `<div class="prose" data-key="${esc2(item.key)}"${opened}>${renderMarkdown(item.text)}</div>`;
	}

	function toolTarget(item) {
		const i = item.input || {};
		const p = i.path || i.filePath || i.file || i.pattern || i.command || i.query;
		if (typeof p !== 'string') {
			return '';
		}
		return p.split('\n')[0].slice(0, 80);
	}

	function renderPermission(perm) {
		const target = perm.resources?.[0] || perm.action;
		return h(`<div class="perm">
			<div class="perm-head">&#x26E1; Permission Required: ${esc(perm.action)}</div>
			<div class="perm-target">${esc(target)}</div>
			${perm.message ? `<div class="perm-msg">${esc(perm.message)}</div>` : ''}
			<div class="perm-actions">
				<button class="btn primary" data-perm="${esc(perm.id)}" data-decision="once">Allow</button>
				<button class="btn secondary" data-perm="${esc(perm.id)}" data-decision="always">Allow Always</button>
				<button class="btn ghost" data-perm="${esc(perm.id)}" data-decision="reject">Reject</button>
			</div>
		</div>`);
	}

	// The question tool asks through the server's form API: options render as
	// buttons, anything else as a text box. Radio group picks one value per field.
	function renderForm(form) {
		const fields = form.fields || [];
		const rows = fields.map((f) => {
			const label = `<div class="form-label">${esc(f.title || f.key)}</div>${f.description ? `<div class="form-desc">${esc(f.description)}</div>` : ''}`;
			if (f.options?.length) {
				return `<div class="form-field" data-key="${esc(f.key)}" data-type="${esc(f.type)}">${label}<div class="form-options">
					${f.options.map((o) => `<button class="btn secondary form-opt" data-form="${esc(form.id)}" data-key="${esc(f.key)}" data-type="${esc(f.type)}" data-value="${esc(o.value)}" title="${esc(o.description || '')}">${esc(o.label)}</button>`).join('')}
				</div></div>`;
			}
			return `<div class="form-field" data-key="${esc(f.key)}" data-type="${esc(f.type)}">${label}
				<input class="form-input" data-key="${esc(f.key)}" placeholder="${esc(f.description || '')}" /></div>`;
		}).join('');
		return h(`<div class="perm form-card" data-form="${esc(form.id)}">
			<div class="perm-head">${esc(form.title || 'Question')}</div>
			${rows}
			<div class="perm-actions">
				<button class="btn primary" data-form-submit="${esc(form.id)}">Submit</button>
				<button class="btn ghost" data-form-cancel="${esc(form.id)}">Dismiss</button>
			</div>
		</div>`);
	}

	function formAnswer(card) {
		const answer = {};
		for (const field of card.querySelectorAll('.form-field')) {
			const key = field.dataset.key;
			const picked = field.querySelector('.form-opt.picked');
			if (picked) {
				answer[key] = field.dataset.type === 'multiselect' ? [picked.dataset.value] : picked.dataset.value;
				continue;
			}
			const input = field.querySelector('.form-input');
			if (input && input.value.trim()) {
				answer[key] = input.value.trim();
			}
		}
		return answer;
	}

	// ---------- composer ----------

	function renderComposer() {
		const agent = state.session?.agent || state.agents[0]?.id || 'build';
		const model = state.session?.model;
		const modelName = model ? modelLabel(model) : state.models[0]?.name || 'model';
		const st = { selStart: inputText.length, selEnd: inputText.length };
		const el = h(`<div class="composer">
			<div class="active-file">${state.activeFile ? `<span class="chip">&lt;/&gt; ${esc(state.activeFile)}</span><button class="icon" data-msg="dropActive" title="Exclude active file">&#x2715;</button>` : ''}</div>
			<div class="attach-row" id="uploadRow"></div>
			<textarea id="input" rows="2" placeholder="@ files &middot; / skills &middot; shift+tab ask/auto">${esc(inputText)}</textarea>
			<div class="mention" id="mention" hidden></div>
			<div class="toolbar">
				<div class="tb-left">
					<button class="icon plus" data-msg="pickUpload" title="Upload file">+</button>
					<button class="pill agent" id="agentBtn" data-popover-anchor title="Agent">/ ${esc(agent)}</button>
					<span class="divider"></span>
					<div class="chips" id="attachChips"></div>
				</div>
				<div class="tb-right">
					<button class="pill model" id="modelBtn" data-popover-anchor title="${esc(model ? model.providerID : '')}">${esc(modelName)}</button>
					${variantsOf(model).length ? `<button class="pill effort ${model?.variant ? 'set' : ''}" id="effortBtn" data-popover-anchor title="Reasoning effort">${esc(model?.variant || 'default')}</button>` : ''}
					<button class="pill mode ${state.mode === 'auto' ? 'auto' : ''}" id="modeBtn">${state.mode === 'auto' ? '&#x26A1; Auto' : 'Ask'}</button>
					<button class="submit ${state.busy ? 'stop' : ''}" id="submitBtn" title="${state.busy ? 'Stop' : 'Send'}">${state.busy ? '<span class="spinner" aria-label="Working"></span>' : '&#x2191;'}</button>
				</div>
			</div>
		</div>`);
		const ta = el.querySelector('#input');
		ta.value = inputText;
		ta.oninput = () => {
			inputText = ta.value;
			ta.style.height = 'auto';
			ta.style.height = Math.min(ta.scrollHeight, 200) + 'px';
			detectMention(ta);
		};
		ta.onkeydown = (e) => onInputKey(e, ta);
		ta.onpaste = (e) => onPaste(e, ta);
		setTimeout(() => {
			if (panelKind) {
				return; // the open panel owns focus
			}
			ta.focus();
			ta.selectionStart = ta.selectionEnd = ta.value.length;
			ta.style.height = 'auto';
			ta.style.height = Math.min(ta.scrollHeight, 200) + 'px';
		}, 0);
		const chipBox = el.querySelector('#attachChips');
		for (const c of chips) {
			const chip = h(`<span class="chip"><span class="chip-label">${esc(c.start ? `${c.name}#L${c.start}-${c.end ?? c.start}` : c.name)}</span><button class="x" title="Remove">&#x2715;</button></span>`);
			chip.querySelector('.x').onclick = () => {
				chips = chips.filter((x) => x !== c);
				render();
			};
			chipBox.appendChild(chip);
		}
		const uploadRow = el.querySelector('#uploadRow');
		for (const u of uploads) {
			const chip = h(`<span class="chip upload-chip"><span class="chip-label">&#x1F4CE; ${esc(u.name)}</span><button class="x" title="Remove">&#x2715;</button></span>`);
			chip.querySelector('.x').onclick = () => {
				uploads = uploads.filter((x) => x.id !== u.id);
				render();
			};
			uploadRow.appendChild(chip);
		}
		el.querySelector('#submitBtn').onclick = () => (state.busy ? send({ type: 'abort' }) : submit());
		el.querySelector('#modeBtn').onclick = () => toggleMode();
		el.querySelector('#agentBtn').onclick = showAgentMenu;
		el.querySelector('#modelBtn').onclick = () => openPanel('model');
		const effortBtn = el.querySelector('#effortBtn');
		if (effortBtn) {
			effortBtn.onclick = () => openPanel('effort');
		}
		requestAnimationFrame(() => {
			const m = document.getElementById('mention');
			if (mention.open && m) {
				drawMention(m);
			}
		});
		return el;
	}

	function modelLabel(ref) {
		const m = state.models.find((x) => x.modelID === ref.id && x.providerID === ref.providerID) || state.models.find((x) => x.modelID === ref.id);
		const base = m ? m.name : ref.id;
		return ref.variant && ref.variant !== 'default' ? `${base} (${ref.variant})` : base;
	}

	// Hides the picker without a full re-render, so focus and caret stay put.
	function closeMention() {
		if (!mention.open) {
			return;
		}
		mention.open = false;
		const box = document.getElementById('mention');
		if (box) {
			box.hidden = true;
			box.innerHTML = '';
		}
	}

	// Triggers on a bare "@" or "/" token at the caret, for files and skills.
	// Clipboard images cannot reach the server as files, so hand the bytes to the host.
	function onPaste(e, ta) {
		const items = e.clipboardData?.items || [];
		const images = [...items].filter((i) => i.kind === 'file' && i.type.startsWith('image/'));
		if (!images.length) {
			return; // let text paste behave normally
		}
		e.preventDefault();
		for (const item of images) {
			const file = item.getAsFile();
			if (!file) {
				continue;
			}
			const reader = new FileReader();
			reader.onload = () => send({ type: 'pasteImage', dataUrl: String(reader.result), name: file.name || undefined });
			reader.readAsDataURL(file);
		}
		ta.focus();
	}

	function detectMention(ta) {
		const before = ta.value.slice(0, ta.selectionStart);
		const at = before.lastIndexOf('@');
		const slash = before.lastIndexOf('/');
		const pos = Math.max(at, slash);
		if (pos < 0 || !(pos === 0 || /\s/.test(before[pos - 1])) || /\s/.test(before.slice(pos + 1))) {
			closeMention();
			return;
		}
		mention.kind = before[pos] === '/' ? 'skill' : 'file';
		mention.open = true;
		mention.start = pos;
		mention.query = before.slice(pos + 1);
		mention.queryId++;
		if (mention.kind === 'skill') {
			const q = mention.query.toLowerCase();
			// Commands are pinned while the query can still become their name.
			const pinned = [];
			if (!q || 'mcp'.startsWith(q)) {
				pinned.push({ id: 'mcp', name: 'mcp', description: 'MCP server status', panel: 'mcp' });
			}
			if (!q || 'model'.startsWith(q)) {
				pinned.push({ id: 'model', name: 'model', description: 'Switch model', panel: 'model' });
			}
			if (!q || 'effort'.startsWith(q)) {
				pinned.push({ id: 'effort', name: 'effort', description: 'Reasoning effort level', panel: 'effort' });
			}
			mention.items = pinned.concat(state.skills.filter((s) => s.id.toLowerCase().includes(q)).slice(0, 20));
			mention.index = 0;
			const box = document.getElementById('mention');
			if (box) {
				drawMention(box);
			}
			return;
		}
		const id = mention.queryId;
		send(mention.query ? { type: 'findFiles', queryId: id, query: mention.query } : { type: 'listDir', queryId: id });
	}

	function mcpDot(status) {
		if (status === 'connected') {
			return '<span class="dot ok"></span>';
		}
		if (status === 'needs_auth') {
			return '<span class="dot auth"></span>';
		}
		if (status === 'failed') {
			return '<span class="dot bad"></span>';
		}
		return '<span class="dot muted"></span>';
	}

	function mcpLabel(status) {
		return { connected: 'connected', needs_auth: 'needs auth', failed: 'broken', disabled: 'disabled', pending: 'pending' }[status] || status;
	}

	function drawMcp(host) {
		if (!host) {
			return;
		}
		const rows = state.mcp || [];
		const connected = rows.filter((m) => m.status === 'connected').length;
		const broken = rows.filter((m) => m.status === 'failed').length;
		const auth = rows.filter((m) => m.status === 'needs_auth').length;
		host.innerHTML = `<div class="mcp-head"><span>MCP Servers</span><span class="mcp-tally">${connected} up \u00b7 ${broken} broken \u00b7 ${auth} auth</span><button class="icon" id="mcpRefresh" title="Refresh">&#x21BB;</button><button class="icon" id="mcpClose" title="Close">&#x2715;</button></div>` +
			(rows.length
				? rows
						.map(
							(m) =>
								`<div class="mcp-row ${esc(m.status)}">${mcpDot(m.status)}<span class="mcp-name">${esc(m.name)}</span><span class="mcp-status">${esc(mcpLabel(m.status))}</span>${m.error ? `<div class="mcp-error">${esc(m.error)}</div>` : ''}</div>`,
						)
						.join('')
				: '<div class="mcp-row muted"><span class="mcp-name">No MCP servers configured</span></div>');
		const btn = host.querySelector('#mcpRefresh');
		if (btn) {
			btn.onclick = () => send({ type: 'refreshMcp' });
		}
		const close = host.querySelector('#mcpClose');
		if (close) {
			close.onclick = () => closePanel();
		}
	}

	// Panels (/mcp, /model) are centered modals, not timeline cards.
	function openPanel(kind) {
		panelKind = kind;
		modelQuery = '';
		mention.open = false;
		const box = document.getElementById('mention');
		if (box) {
			box.hidden = true;
			box.innerHTML = '';
		}
		// render() first so the composer reflects the text we just stripped.
		render();
		const pop = document.getElementById('mcpPop');
		if (pop) {
			pop.hidden = false;
			pop.classList.add('mcp-card');
			drawPanel(pop);
		}
		if (kind === 'mcp') {
			send({ type: 'refreshMcp' });
		} else {
			focusModelSearch();
		}
	}

	function closePanel() {
		panelKind = null;
		modelQuery = '';
		const pop = document.getElementById('mcpPop');
		if (pop) {
			pop.hidden = true;
			pop.innerHTML = '';
		}
		const backdrop = document.getElementById('mcpBackdrop');
		if (backdrop) {
			backdrop.hidden = true;
		}
	}

	function drawPanel(host) {
		if (panelKind === 'model') {
			drawModel(host);
		} else if (panelKind === 'effort') {
			drawEffort(host);
		} else {
			drawMcp(host);
		}
	}

	// Effort levels come from the selected model's variants (the server's own
	// vocabulary); picking one re-applies the model with that variant.
	function variantsOf(ref) {
		const m = ref && (state.models.find((x) => x.modelID === ref.id && x.providerID === ref.providerID) || state.models.find((x) => x.modelID === ref.id));
		return (m?.variants || []).map((v) => v.id || v);
	}

	function drawEffort(host) {
		if (!host) {
			return;
		}
		const levels = variantsOf(state.session?.model);
		const current = state.session?.model?.variant || 'default';
		host.innerHTML =
			`<div class="mcp-head"><span>Effort</span><span class="mcp-tally">${esc(state.session?.model?.id || '')}</span><button class="icon" id="effortClose" title="Close">&#x2715;</button></div>` +
			(levels.length
				? ['default', ...levels.filter((l) => l !== 'default')]
						.map((l) => `<div class="mcp-row model-row ${l === current ? 'active' : ''}" data-effort="${esc(l)}"><span class="mcp-name">${esc(l)}</span>${l === current ? '<span class="mcp-status">active</span>' : ''}</div>`)
						.join('')
				: '<div class="mcp-row muted"><span class="mcp-name">This model has no effort levels</span></div>');
		host.querySelectorAll('[data-effort]').forEach((row) => {
			row.onclick = () => {
				const model = state.session?.model;
				if (model) {
					const variant = row.dataset.effort === 'default' ? undefined : row.dataset.effort;
					send({ type: 'switchModel', model: { id: model.id, providerID: model.providerID, variant } });
				}
				closePanel();
			};
		});
		host.querySelector('#effortClose').onclick = () => closePanel();
	}

	function focusModelSearch() {
		const q = document.getElementById('modelSearch');
		if (q) {
			q.focus();
		}
	}

	function drawModel(host) {
		if (!host) {
			return;
		}
		const current = state.session?.model;
		const q = modelQuery.toLowerCase();
		const rows = state.models.filter(
			(m) => !q || m.name.toLowerCase().includes(q) || m.modelID.toLowerCase().includes(q) || m.providerID.toLowerCase().includes(q),
		);
		host.innerHTML =
			`<div class="mcp-head"><span>Model</span><span class="mcp-tally">${rows.length} / ${state.models.length}</span><button class="icon" id="modelClose" title="Close">&#x2715;</button></div>` +
			`<div class="mcp-search"><input id="modelSearch" type="text" placeholder="Search models..." value="${esc(modelQuery)}" /></div>` +
			(rows.length
				? rows
						.map((m) => {
							const active = current && current.id === m.modelID && current.providerID === m.providerID;
							const label = m.providerID === 'opencode' ? m.name : `${m.providerID} / ${m.name}`;
							return `<div class="mcp-row model-row ${active ? 'active' : ''}" data-model="${esc(m.providerID)}|${esc(m.modelID)}"><span class="mcp-name">${esc(label)}</span>${active ? '<span class="mcp-status">active</span>' : ''}</div>`;
						})
						.join('')
				: '<div class="mcp-row muted"><span class="mcp-name">No matching models</span></div>');
		const input = host.querySelector('#modelSearch');
		input.oninput = () => {
			modelQuery = input.value;
			const at = input.selectionStart;
			drawModel(host);
			const next = host.querySelector('#modelSearch');
			next.focus();
			next.selectionStart = next.selectionEnd = at;
		};
		input.onkeydown = (e) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				closePanel();
			}
		};
		host.querySelectorAll('[data-model]').forEach((row) => {
			row.onclick = () => {
				const [providerID, modelID] = row.dataset.model.split('|');
				const m = state.models.find((x) => x.modelID === modelID && x.providerID === providerID);
				send({ type: 'switchModel', model: { id: modelID, providerID, variant: m?.variants?.[0]?.id } });
				closePanel();
			};
		});
		host.querySelector('#modelClose').onclick = () => closePanel();
	}

	function drawMention(box) {
		box.hidden = false;
		if (mention.kind === 'skill') {
			const row = (s, i) =>
				`<div class="mention-item ${i === mention.index ? 'sel' : ''}" data-i="${i}"><span class="m-name">/${esc(s.id)}</span><span class="m-desc">${esc(s.description || '')}</span></div>`;
			box.innerHTML = mention.items.map(row).join('') || '<div class="mention-item empty">No matching skills</div>';
		} else {
			box.innerHTML = mention.items.length
				? mention.items
						.map((f, i) => `<div class="mention-item ${i === mention.index ? 'sel' : ''}" data-i="${i}">${esc(f.path)}</div>`)
						.join('')
				: '<div class="mention-item empty">No files found</div>';
		}
		box.querySelectorAll('.mention-item[data-i]').forEach((row) => {
			row.onclick = () => pickMention(Number(row.dataset.i));
		});
		const sel = box.querySelector('.mention-item.sel');
		if (sel) {
			const top = sel.offsetTop;
			const bottom = top + sel.offsetHeight;
			if (top < box.scrollTop) {
				box.scrollTop = top;
			} else if (bottom > box.scrollTop + box.clientHeight) {
				box.scrollTop = bottom - box.clientHeight;
			}
		}
	}

	function pickMention(i) {
		const picked = mention.items[i];
		if (!picked) {
			return;
		}
		const ta = document.getElementById('input');
		const caret = ta.selectionStart;
		inputText = inputText.slice(0, mention.start) + inputText.slice(caret);
		if (picked.panel) {
			// Command rows only open their panel; they are not prompt attachments.
			openPanel(picked.panel);
			return;
		}
		if (mention.kind === 'skill') {
			// Skills read as Markdown in the prompt, the way the CLI shows them.
			const insert = `/${picked.id} `;
			inputText = inputText.slice(0, mention.start) + insert + inputText.slice(caret);
			mention.open = false;
			render();
			const next = document.getElementById('input');
			if (next) {
				next.focus();
				next.selectionStart = next.selectionEnd = mention.start + insert.length;
			}
			return;
		}
		chips.push({ path: picked.path, name: picked.path.split('/').pop() });
		mention.open = false;
		render();
	}

	function onInputKey(e, ta) {
		if (mention.open) {
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				mention.index = Math.min(mention.index + 1, mention.items.length - 1);
				drawMention(document.getElementById('mention'));
				return;
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				mention.index = Math.max(mention.index - 1, 0);
				drawMention(document.getElementById('mention'));
				return;
			}
			if (e.key === 'Enter' || e.key === 'Tab') {
				e.preventDefault();
				pickMention(mention.index);
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				closeMention();
				return;
			}
		}
		if (e.key === 'Escape' && panelKind) {
			e.preventDefault();
			closePanel();
			return;
		}
		if (e.key === 'Tab' && e.shiftKey) {
			e.preventDefault();
			toggleMode();
			return;
		}
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			submit();
		}
	}

	function toggleMode() {
		send({ type: 'mode', mode: state.mode === 'auto' ? 'ask' : 'auto' });
	}

	function submit() {
		const text = inputText.trim();
		if (!text) {
			return;
		}
		// Sending a command alone opens its panel instead of prompting.
		const cmd = text.match(/^\/(mcp|model|effort)$/i);
		if (cmd) {
			inputText = '';
			chips = [];
			skills = [];
			openPanel(cmd[1].toLowerCase());
			return;
		}
		const all = chips.slice();
		if (state.activeFile && !all.some((c) => c.path === state.activeFile)) {
			all.unshift({ path: state.activeFile, name: state.activeFile.split('/').pop() });
		}
		// Any /skill token left in the text is an attachment, same as picking it.
		const mentioned = [...text.matchAll(/(^|\s)\/([a-z0-9][\w.-]*)/gi)].map((m) => m[2]);
		const known = new Set(state.skills.map((s) => s.id));
		const attached = [...new Set([...skills, ...mentioned.filter((id) => known.has(id))])];
		send({ type: 'prompt', text, chips: all, skills: attached, uploads: uploads.map((u) => u.id) });
		inputText = '';
		chips = [];
		skills = [];
		uploads = [];
		render();
	}

	// ---------- popovers ----------

	function closePopovers() {
		document.querySelectorAll('.popover').forEach((p) => p.remove());
	}

	function popover(anchor, title, rows) {
		closePopovers();
		const box = h(`<div class="popover"><div class="pop-title">${esc(title)}</div><div class="pop-body"></div></div>`);
		const body = box.querySelector('.pop-body');
		for (const r of rows) {
			const row = h(`<div class="pop-row ${r.active ? 'active' : ''}">${esc(r.label)}</div>`);
			row.onclick = () => {
				closePopovers();
				r.onPick();
			};
			body.appendChild(row);
		}
		document.body.appendChild(box);
		const rect = anchor.getBoundingClientRect();
		box.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 260)) + 'px';
		// Below the anchor when it fits, above only as a fallback. Header menus open downward.
		const spaceBelow = window.innerHeight - rect.bottom - 8;
		if (spaceBelow >= 180) {
			box.style.top = rect.bottom + 6 + 'px';
			box.style.maxHeight = Math.min(spaceBelow, 360) + 'px';
		} else {
			box.style.bottom = window.innerHeight - rect.top + 6 + 'px';
			box.style.maxHeight = Math.min(rect.top - 14, 360) + 'px';
		}
	}

	function showAgentMenu() {
		popover(document.getElementById('agentBtn'), 'Agent', state.agents.map((a) => ({ label: a.name, active: a.id === state.session?.agent, onPick: () => send({ type: 'switchAgent', agent: a.id }) })));
	}

	function showHistory() {
		popover(
			document.getElementById('historyBtn'),
			'Sessions',
			state.sessions.slice(0, 30).map((s) => ({
				label: s.title || s.id,
				active: s.id === state.session?.id,
				onPick: () => send({ type: 'switchSession', sessionID: s.id }),
			})),
		);
	}

	// ---------- events ----------

	function send(msg) {
		vscode.postMessage(msg);
	}

	app.addEventListener('click', (e) => {
		const t = e.target;
		if (!(t instanceof Element)) {
			return;
		}
		const copyBtn = t.closest('[data-copy]');
		if (copyBtn) {
			const pre = document.getElementById(copyBtn.dataset.copy);
			if (pre) {
				navigator.clipboard.writeText(pre.textContent || '');
				copyBtn.textContent = 'Copied';
				setTimeout(() => (copyBtn.textContent = 'Copy'), 1200);
			}
			return;
		}
		const permBtn = t.closest('[data-perm]');
		if (permBtn) {
			send({ type: 'permissionReply', requestID: permBtn.dataset.perm, decision: permBtn.dataset.decision });
			return;
		}
		const formOpt = t.closest('.form-opt');
		if (formOpt) {
			for (const sib of formOpt.parentElement.querySelectorAll('.form-opt')) {
				sib.classList.remove('picked');
			}
			formOpt.classList.add('picked');
			return;
		}
		const formSubmit = t.closest('[data-form-submit]');
		if (formSubmit) {
			const card = formSubmit.closest('.form-card');
			send({ type: 'formReply', formID: formSubmit.dataset.formSubmit, answer: formAnswer(card) });
			return;
		}
		const formCancel = t.closest('[data-form-cancel]');
		if (formCancel) {
			send({ type: 'formReply', formID: formCancel.dataset.formCancel, answer: {}, cancel: true });
			return;
		}
		const promptBtn = t.closest('[data-prompt]');
		if (promptBtn) {
			const text = promptBtn.dataset.prompt;
			const ch = state.activeFile ? [{ path: state.activeFile, name: state.activeFile.split('/').pop() }] : [];
			send({ type: 'prompt', text, chips: ch, skills: [], uploads: uploads.map((u) => u.id) });
			uploads = [];
			return;
		}
		const msgBtn = t.closest('[data-msg]');
		if (msgBtn) {
			const kind = msgBtn.dataset.msg;
			if (kind === 'mention') {
				const ta = document.getElementById('input');
				ta.focus();
				const pos = ta.selectionStart;
				ta.value = ta.value.slice(0, pos) + '@' + ta.value.slice(pos);
				inputText = ta.value;
				ta.selectionStart = ta.selectionEnd = pos + 1;
				detectMention(ta);
				return;
			}
			if (kind === 'dropActive') {
				state.activeFile = null;
				render();
				return;
			}
			if (kind === 'setAuto' || kind === 'setAsk') {
				send({ type: 'mode', mode: kind === 'setAuto' ? 'auto' : 'ask' });
				return;
			}
			send({ type: kind });
			return;
		}
		if (t.id === 'historyBtn') {
			showHistory();
			return;
		}
		if (!t.closest('.popover') && !t.closest('[data-popover-anchor]')) {
			closePopovers();
		}
	});

	window.addEventListener('message', (e) => {
		const msg = e.data;
		switch (msg.type) {
			case 'state':
				Object.assign(state, msg.state);
				render();
				break;
			case 'message':
				if (state.messages.some((m) => m.id === msg.message.id)) {
					state.messages = state.messages.map((m) => (m.id === msg.message.id ? msg.message : m));
				} else {
					state.messages.push(msg.message);
				}
				render();
				break;
			case 'delta': {
				// Mirror into state so a full re-render keeps streamed text.
				let sm = state.messages.find((m) => m.id === msg.messageID);
				if (!sm) {
					sm = { id: msg.messageID, role: 'assistant', time: Date.now(), items: [] };
					state.messages.push(sm);
				}
				if (!sm.items) {
					sm.items = [];
				}
				let si = sm.items.find((i) => i.key === msg.key);
				if (!si) {
					si = msg.kind === 'reasoning' ? { key: msg.key, kind: 'reasoning', text: '' } : { key: msg.key, kind: 'text', text: '' };
					sm.items.push(si);
				}
				if (si.kind === 'text' || si.kind === 'reasoning') {
					si.text += msg.text;
				}
				const el = document.querySelector(`.node.assistant[data-mid="${CSS.escape(msg.messageID)}"]`);
				if (!el) {
					render();
					break;
				}
				if (msg.kind === 'reasoning') {
					let body = el.querySelector(`.reasoning[data-key="${CSS.escape(msg.key)}"] .reason-body`);
					if (!body) {
						const det = h(`<details class="reasoning" data-key="${esc2(msg.key)}" open><summary><span class="dot muted"></span><span class="lbl">Thinking</span><span class="chev">&#x203A;</span></summary><div class="reason-body"></div></details>`);
						el.appendChild(det);
						body = det.querySelector('.reason-body');
					}
					body.dataset.raw = (body.dataset.raw || '') + msg.text;
					body.textContent = body.dataset.raw;
				} else {
					let prose = el.querySelector(`.prose[data-key="${CSS.escape(msg.key)}"]`);
					if (!prose) {
						prose = h(`<div class="prose" data-key="${esc2(msg.key)}"></div>`);
						el.appendChild(prose);
					}
					prose.dataset.raw = (prose.dataset.raw || '') + msg.text;
					prose.innerHTML = renderMarkdown(prose.dataset.raw);
				}
				scrollToEnd();
				break;
			}
			case 'item': {
				const el = document.querySelector(`.node.assistant[data-mid="${CSS.escape(msg.messageID)}"]`);
				if (!el) {
					render();
					break;
				}
				const old = el.querySelector(`[data-key="${CSS.escape(msg.key)}"]`);
				const fresh = h(renderItem(msg.item));
				if (old) {
					if (old.tagName === 'DETAILS' && old.hasAttribute('open')) {
						fresh.setAttribute('open', '');
					}
					old.replaceWith(fresh);
				} else {
					el.appendChild(fresh);
				}
				scrollToEnd();
				break;
			}
			case 'files':
				if (msg.queryId === mention.queryId) {
					mention.items = msg.items;
					mention.index = 0;
					const box = document.getElementById('mention');
					if (box) {
						drawMention(box);
					}
				}
				break;
			case 'chip':
				chips.push(msg.chip);
				render();
				break;
			case 'upload':
				uploads.push(msg.upload);
				render();
				break;
			case 'focus': {
				const ta = document.getElementById('input');
				if (ta) {
					ta.focus();
				}
				break;
			}
			default:
				break;
		}
	});

	function scrollToEnd() {
		const s = document.getElementById('scroll');
		if (s) {
			s.scrollTop = s.scrollHeight;
		}
	}

	render();
	send({ type: 'ready' });
})();
