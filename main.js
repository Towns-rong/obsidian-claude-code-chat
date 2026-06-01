const { Plugin, ItemView, MarkdownRenderer } = require('obsidian');
const { spawn } = require('child_process');

const VIEW_TYPE = 'claude-bridge-view';
const MAX_CONTEXT_LENGTH = 30000;

// ========== Chat View ==========
class ClaudeChatView extends ItemView {
    constructor(leaf) {
        super(leaf);
        this.messages = [];
        this.isProcessing = false;
        this.hasSession = false;
        this.includeNoteContext = true;
        this.activeFilePath = null;
        // streaming state
        this.streamingEl = null;
        this.streamingBody = null;
        this.streamingText = '';
    }

    getViewType() { return VIEW_TYPE; }
    getDisplayText() { return 'Claude 对话'; }
    getIcon() { return 'message-square'; }

    async onOpen() {
        const container = this.containerEl.children[1];
        container.empty();
        container.addClass('claude-chat-view');

        // ---- Toolbar ----
        const toolbar = container.createDiv('claude-chat-toolbar');

        // Context toggle
        this.contextToggle = toolbar.createEl('button', {
            text: '📄 含笔记: ON',
            attr: { title: '切换是否将当前笔记内容发送给 Claude' }
        });
        this.contextToggle.addEventListener('click', () => {
            this.includeNoteContext = !this.includeNoteContext;
            this.contextToggle.textContent = this.includeNoteContext ? '📄 含笔记: ON' : '📄 含笔记: OFF';
            this.contextToggle.className = this.includeNoteContext ? 'ctx-on' : 'ctx-off';
        });
        this.contextToggle.className = 'ctx-on';

        // Active note indicator
        this.noteIndicator = toolbar.createDiv('note-indicator');
        this.updateActiveNoteDisplay();

        // Quick actions
        const actions = toolbar.createDiv('quick-actions');
        const quickBtns = ['分析笔记', '总结要点', '解释概念', '改写'];
        quickBtns.forEach(action => {
            const btn = actions.createEl('button', { text: action });
            btn.addEventListener('click', () => this.quickAction(action));
        });

        // Chat controls
        const newBtn = toolbar.createEl('button', { text: '＋ 新对话' });
        newBtn.addEventListener('click', () => this.newChat());
        const clearBtn = toolbar.createEl('button', { text: '清屏' });
        clearBtn.addEventListener('click', () => this.clearMessages());

        // ---- Messages ----
        this.messagesEl = container.createDiv('claude-chat-messages');
        this.messagesEl.addEventListener('click', (e) => {
            const codeEl = e.target.closest('pre code');
            if (codeEl) {
                navigator.clipboard.writeText(codeEl.textContent).catch(() => {});
            }
        });

        // ---- Input ----
        const inputArea = container.createDiv('claude-chat-input-area');
        this.inputEl = inputArea.createEl('textarea', {
            attr: {
                placeholder: '直接提问，当前笔记会自动作为上下文...  Enter 发送, Shift+Enter 换行',
                rows: '2'
            }
        });
        this.inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }
        });
        this.inputEl.addEventListener('input', () => this.autoResize());

        this.sendBtn = inputArea.createEl('button', { text: '发送' });
        this.sendBtn.addEventListener('click', () => this.sendMessage());

        // ---- Status ----
        this.statusEl = container.createDiv('claude-chat-status');
        this.setStatus('就绪');

        // ---- Track active file (auto-cleaned by Component.registerEvent) ----
        this.registerEvent(
            this.app.workspace.on('active-leaf-change', () => this.updateActiveNoteDisplay())
        );
        this.registerEvent(
            this.app.workspace.on('file-open', () => this.updateActiveNoteDisplay())
        );

        this.inputEl.focus();
    }

    // ========== Active Note ==========
    updateActiveNoteDisplay() {
        const file = this.app.workspace.getActiveFile();
        if (file && file.extension === 'md') {
            this.activeFilePath = file.path;
            if (this.noteIndicator) {
                this.noteIndicator.textContent = `📝 ${file.name}`;
                this.noteIndicator.title = `全路径: ${file.path}`;
            }
        } else {
            this.activeFilePath = null;
            if (this.noteIndicator) {
                this.noteIndicator.textContent = '📝 无';
            }
        }
    }

    async getActiveNoteContent() {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== 'md') return null;
        try {
            let content = await this.app.vault.read(file);
            if (content.length > MAX_CONTEXT_LENGTH) {
                content = content.substring(0, MAX_CONTEXT_LENGTH)
                    + '\n\n---\n*(内容过长，已截取前 30000 字符)*';
            }
            return { path: file.path, name: file.name, content };
        } catch (e) {
            return null;
        }
    }

    // ========== Quick Actions ==========
    async quickAction(action) {
        const prompts = {
            '分析笔记': '请分析这篇笔记的主要内容、结构和逻辑脉络。',
            '总结要点': '请以要点形式总结这篇笔记的核心内容。',
            '解释概念': '请解释这篇笔记中涉及的核心概念，用通俗的语言说明。',
            '改写': '请帮我优化这篇笔记的表达，使其更清晰有条理，同时保留原意和所有关键信息。',
        };
        const prompt = prompts[action];
        if (!prompt) return;
        this.inputEl.value = prompt;
        this.sendMessage();
    }

    // ========== Prompt Building ==========
    async buildPrompt(userMessage) {
        if (!this.includeNoteContext) return userMessage;

        const noteInfo = await this.getActiveNoteContent();
        if (!noteInfo) return userMessage;

        // Escape the note content so it doesn't confuse the model
        return [
            `我正在 Obsidian 中查看笔记「${noteInfo.name}」(路径: ${noteInfo.path})。`,
            ``,
            `笔记内容如下：`,
            `---`,
            noteInfo.content,
            `---`,
            ``,
            `我的问题：${userMessage}`,
        ].join('\n');
    }

    // ========== Status ==========
    setStatus(text) {
        if (this.statusEl) this.statusEl.textContent = text;
    }

    autoResize() {
        this.inputEl.style.height = 'auto';
        this.inputEl.style.height = Math.min(this.inputEl.scrollHeight, 150) + 'px';
    }

    // ========== Message Rendering ==========
    addUserMessage(text, contextNote) {
        const el = this.messagesEl.createDiv('claude-chat-msg user');
        el.createDiv('msg-label').textContent = 'YOU';
        if (contextNote) {
            el.createDiv('context-badge').textContent = `📎 ${contextNote}`;
        }
        el.createDiv('msg-text').textContent = text;
        this.messages.push({ role: 'user', text });
        this.scrollBottom();
        return el;
    }

    addClaudeMessage(text) {
        const el = this.messagesEl.createDiv('claude-chat-msg claude');
        el.createDiv('msg-label').textContent = 'CLAUDE';
        const body = el.createDiv('msg-body');
        MarkdownRenderer.renderMarkdown(text, body, '', this);
        this.messages.push({ role: 'claude', text });
        this.scrollBottom();
        return el;
    }

    addErrorMessage(text) {
        const el = this.messagesEl.createDiv('claude-chat-msg error');
        el.createDiv('error-text').textContent = text;
        this.messages.push({ role: 'error', text });
        this.scrollBottom();
    }

    addLoading(message) {
        this.removeLoading();
        this.loadingEl = this.messagesEl.createDiv('claude-chat-loading');
        this.loadingEl.createDiv('spinner');
        this.loadingEl.createSpan({ text: message || 'Claude 思考中...' });
        this.scrollBottom();
    }

    removeLoading() {
        if (this.loadingEl) { this.loadingEl.remove(); this.loadingEl = null; }
    }

    scrollBottom() {
        requestAnimationFrame(() => {
            this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
        });
    }

    // ========== Streaming Helpers ==========
    createStreamingMessage() {
        this.streamingEl = this.messagesEl.createDiv('claude-chat-msg claude streaming');
        this.streamingEl.createDiv('msg-label').textContent = 'CLAUDE';
        this.streamingBody = this.streamingEl.createDiv('msg-body');
        this.streamingText = '';
    }

    appendStreamingChunk(text) {
        this.streamingText += text;
        if (this.streamingBody) {
            this.streamingBody.empty();
            MarkdownRenderer.renderMarkdown(this.streamingText, this.streamingBody, '', this);
        }
        this.scrollBottom();
    }

    finalizeStreamingMessage() {
        if (this.streamingEl) {
            this.streamingEl.removeClass('streaming');
            this.messages.push({ role: 'claude', text: this.streamingText });
        }
        this.streamingEl = null;
        this.streamingBody = null;
        this.streamingText = '';
    }

    // ========== Core: Send to Claude ==========
    async sendMessage() {
        if (this.isProcessing) return;
        const userText = this.inputEl.value.trim();
        if (!userText) return;

        this.isProcessing = true;
        this.sendBtn.disabled = true;
        this.inputEl.disabled = true;
        this.inputEl.value = '';
        this.inputEl.style.height = 'auto';
        this.setStatus('处理中...');

        const contextNote = this.includeNoteContext ? this.activeFilePath : null;
        this.addUserMessage(userText, contextNote);
        this.addLoading('读取笔记上下文...');

        let fullPrompt;
        try {
            fullPrompt = await this.buildPrompt(userText);
        } catch (e) {
            fullPrompt = userText;
        }

        this.removeLoading();
        this.addLoading();

        try {
            const response = await this.spawnClaude(fullPrompt);
            this.removeLoading();
            this.finalizeStreamingMessage();
            if (response !== null && response !== undefined) {
                // If streaming already rendered it, we're done
                if (!this.streamingText && !response.startsWith('{"type":"')) {
                    this.addClaudeMessage(response);
                }
            }
            this.setStatus('就绪');
        } catch (err) {
            this.removeLoading();
            this.finalizeStreamingMessage();
            this.addErrorMessage(err.message || String(err));
            this.setStatus('出错');
        } finally {
            this.isProcessing = false;
            this.sendBtn.disabled = false;
            this.inputEl.disabled = false;
            this.inputEl.focus();
        }
    }

    spawnClaude(prompt) {
        return new Promise((resolve, reject) => {
            const args = [
                '-p',
                '--output-format', 'stream-json',
                '--verbose'
            ];
            if (this.hasSession) {
                args.push('--continue');
            }

            const proc = spawn('claude', args, {
                shell: true,
                windowsHide: true,
                env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
            });

            // Pipe prompt via stdin to avoid CLI argument encoding issues
            // (Chinese characters, newlines get mangled when passed as argv)
            proc.stdin.setDefaultEncoding('utf-8');
            proc.stdin.write(prompt + '\n');
            proc.stdin.end();

            let stderr = '';
            let seenJsonEvent = false;
            let startedStreaming = false;
            let streamJsonFailed = false;
            let plainStdout = '';

            proc.stdout.on('data', (data) => {
                const chunk = data.toString();
                plainStdout += chunk;

                if (streamJsonFailed) return;

                // Try to parse as stream-json events (newline-delimited JSON)
                const lines = chunk.split('\n');
                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed) continue;
                    try {
                        const event = JSON.parse(trimmed);
                        seenJsonEvent = true;
                        if (event.type === 'assistant') {
                            const text = (event.message?.content || [])
                                .filter(c => c.type === 'text')
                                .map(c => c.text)
                                .join('');
                            if (text) {
                                this.removeLoading();
                                if (!startedStreaming) {
                                    this.createStreamingMessage();
                                    startedStreaming = true;
                                }
                                this.appendStreamingChunk(text);
                            }
                        } else if (event.type === 'result' && event.subtype === 'error') {
                            const errors = event.errors || [];
                            reject(new Error(errors.join('; ') || 'Claude 返回错误'));
                        }
                        // system, init, etc. — valid JSON, not an error
                    } catch (e) {
                        // This line isn't valid JSON
                        // If we've already seen JSON events, stray non-JSON is fine
                        // If we haven't, stream-json might not be supported
                        if (!seenJsonEvent && !startedStreaming) {
                            streamJsonFailed = true;
                            return;
                        }
                    }
                }
            });

            proc.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            proc.on('close', (code) => {
                if (startedStreaming) {
                    this.finalizeStreamingMessage();
                    this.hasSession = true;
                    if (code === 0) {
                        resolve('');
                    } else {
                        reject(new Error(stderr.trim() || `退出码: ${code}`));
                    }
                } else if (streamJsonFailed) {
                    // stream-json wasn't supported, treat as plain text
                    const output = plainStdout.trim();
                    if (code === 0 && output) {
                        this.hasSession = true;
                        resolve(output);
                    } else {
                        const errMsg = stderr.trim() || output || `退出码: ${code}`;
                        reject(new Error(errMsg));
                    }
                } else {
                    // No output at all
                    const errMsg = stderr.trim() || plainStdout.trim() || `进程退出码: ${code}`;
                    if (code === 0 && plainStdout.trim()) {
                        this.hasSession = true;
                        resolve(plainStdout.trim());
                    } else {
                        reject(new Error(errMsg));
                    }
                }
            });

            proc.on('error', (err) => {
                reject(new Error(
                    err.code === 'ENOENT'
                        ? '找不到 claude 命令。请确认 Claude Code 已安装且在 PATH 中。'
                        : `启动失败: ${err.message}`
                ));
            });

            setTimeout(() => {
                if (!proc.killed) {
                    proc.kill();
                    reject(new Error('请求超时 (5 分钟)'));
                }
            }, 300000);
        });
    }

    // ========== Chat Management ==========
    newChat() {
        this.finalizeStreamingMessage();
        this.messagesEl.empty();
        this.messages = [];
        this.hasSession = false;
        this.setStatus('新对话');
        this.inputEl.focus();
    }

    clearMessages() {
        this.finalizeStreamingMessage();
        this.messagesEl.empty();
        this.messages = [];
    }

    async onClose() {
        this.finalizeStreamingMessage();
        // Event cleanup is automatic via Component.registerEvent
    }
}

// ========== Plugin ==========
module.exports = class ClaudeCodePlugin extends Plugin {
    async onload() {
        this.registerView(VIEW_TYPE, (leaf) => new ClaudeChatView(leaf));

        this.addRibbonIcon('message-square', '打开 Claude 对话', () => this.activateView());

        this.addCommand({
            id: 'open-claude-chat',
            name: '打开 Claude 对话',
            callback: () => this.activateView()
        });

        // Send selection to Claude
        this.addCommand({
            id: 'send-selection-to-claude',
            name: '将选中文本发送给 Claude',
            editorCallback: async (editor, view) => {
                const selection = editor.getSelection();
                if (!selection) return;
                const noteName = view.file?.name || '';
                await this.activateView();
                const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
                if (leaves.length > 0) {
                    const chatView = leaves[0].view;
                    chatView.inputEl.value = `关于笔记「${noteName}」中的这段内容：\n\n---\n${selection}\n---\n\n请分析。`;
                    chatView.sendMessage();
                }
            }
        });
    }

    async activateView() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
        if (!leaf) {
            leaf = workspace.getRightLeaf(false);
            await leaf.setViewState({ type: VIEW_TYPE, active: true });
        }
        workspace.revealLeaf(leaf);
    }

    async onunload() {
        this.app.workspace.detachLeavesOfType(VIEW_TYPE);
    }
};
