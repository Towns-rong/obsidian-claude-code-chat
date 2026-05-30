const { Plugin, ItemView, MarkdownRenderer } = require('obsidian');
const { spawn } = require('child_process');

const VIEW_TYPE = 'claude-code-chat-view';

// ========== Chat View ==========
class ClaudeChatView extends ItemView {
    constructor(leaf) {
        super(leaf);
        this.messages = [];
        this.isProcessing = false;
        this.hasSession = false;
    }

    getViewType() { return VIEW_TYPE; }
    getDisplayText() { return 'Claude Chat'; }
    getIcon() { return 'message-square'; }

    async onOpen() {
        const container = this.containerEl.children[1];
        container.empty();
        container.addClass('claude-chat-view');

        // Toolbar
        const toolbar = container.createDiv('claude-chat-toolbar');
        const newBtn = toolbar.createEl('button', { text: '＋ 新对话' });
        newBtn.addEventListener('click', () => this.newChat());
        const clearBtn = toolbar.createEl('button', { text: '清屏' });
        clearBtn.addEventListener('click', () => {
            this.messagesEl.empty();
            this.messages = [];
        });
        this.statusEl = toolbar.createDiv('status');

        // Messages
        this.messagesEl = container.createDiv('claude-chat-messages');
        this.messagesEl.addEventListener('click', (e) => {
            // Copy code block content on click
            const codeEl = e.target.closest('pre code');
            if (codeEl) {
                navigator.clipboard.writeText(codeEl.textContent).catch(() => {});
            }
        });

        // Input
        const inputArea = container.createDiv('claude-chat-input-area');
        this.inputEl = inputArea.createEl('textarea', {
            attr: { placeholder: '输入消息...  Enter 发送, Shift+Enter 换行' }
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

        // Bottom status
        this.bottomStatus = container.createDiv('claude-chat-status');
        this.setStatus('就绪');
        this.inputEl.focus();
    }

    setStatus(text) {
        this.bottomStatus.textContent = text;
    }

    autoResize() {
        this.inputEl.style.height = 'auto';
        this.inputEl.style.height = Math.min(this.inputEl.scrollHeight, 150) + 'px';
    }

    // ---- Message rendering ----
    addUserMessage(text) {
        const el = this.messagesEl.createDiv('claude-chat-msg user');
        el.createDiv('msg-label').textContent = 'YOU';
        el.createDiv().textContent = text;
        this.messages.push({ role: 'user', text });
        this.scrollBottom();
        return el;
    }

    addClaudeMessage(text) {
        const el = this.messagesEl.createDiv('claude-chat-msg claude');
        el.createDiv('msg-label').textContent = 'CLAUDE';
        const body = el.createDiv();
        MarkdownRenderer.renderMarkdown(text, body, '', this);
        this.messages.push({ role: 'claude', text });
        this.scrollBottom();
        return el;
    }

    addErrorMessage(text) {
        const el = this.messagesEl.createDiv('claude-chat-msg error');
        el.textContent = text;
        this.messages.push({ role: 'error', text });
        this.scrollBottom();
    }

    addLoading() {
        this.loadingEl = this.messagesEl.createDiv('claude-chat-loading');
        this.loadingEl.createDiv('spinner');
        this.loadingEl.createSpan({ text: '思考中...' });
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

    // ---- Core: send message to claude CLI ----
    async sendMessage() {
        if (this.isProcessing) return;
        const text = this.inputEl.value.trim();
        if (!text) return;

        this.isProcessing = true;
        this.sendBtn.disabled = true;
        this.inputEl.disabled = true;
        this.inputEl.value = '';
        this.inputEl.style.height = 'auto';
        this.setStatus('处理中...');

        this.addUserMessage(text);
        this.addLoading();

        try {
            const args = ['-p', text];
            if (this.hasSession) {
                args.push('--continue');
            }

            const response = await this.spawnClaude(args);
            this.removeLoading();
            if (response) {
                this.addClaudeMessage(response);
                this.hasSession = true;
            }
            this.setStatus('就绪');
        } catch (err) {
            this.removeLoading();
            this.addErrorMessage('错误: ' + err.message);
            this.setStatus('出错');
        } finally {
            this.isProcessing = false;
            this.sendBtn.disabled = false;
            this.inputEl.disabled = false;
            this.inputEl.focus();
        }
    }

    spawnClaude(args) {
        return new Promise((resolve, reject) => {
            const proc = spawn('claude', args, {
                shell: true,
                windowsHide: true,
                env: { ...process.env }
            });

            let stdout = '';
            let stderr = '';

            proc.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            proc.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            proc.on('close', (code) => {
                if (code === 0) {
                    resolve(stdout.trim());
                } else {
                    const errMsg = stderr.trim() || stdout.trim() || `进程退出码: ${code}`;
                    reject(new Error(errMsg));
                }
            });

            proc.on('error', (err) => {
                reject(new Error(
                    err.code === 'ENOENT'
                        ? '找不到 claude 命令。请确认 Claude Code 已安装且在 PATH 中。'
                        : `启动失败: ${err.message}`
                ));
            });

            // Timeout after 5 minutes
            setTimeout(() => {
                if (!proc.killed) {
                    proc.kill();
                    reject(new Error('请求超时 (5 分钟)'));
                }
            }, 300000);
        });
    }

    // ---- New chat ----
    newChat() {
        this.messagesEl.empty();
        this.messages = [];
        this.hasSession = false;
        this.setStatus('新对话');
        this.inputEl.focus();
    }

    async onClose() {
        // Nothing to clean up
    }
}

// ========== Plugin ==========
module.exports = class ClaudeCodePlugin extends Plugin {
    async onload() {
        this.registerView(VIEW_TYPE, (leaf) => new ClaudeChatView(leaf));

        // Ribbon icon in left sidebar
        this.addRibbonIcon('message-square', '打开 Claude Chat', () => this.activateView());

        // Command palette entry
        this.addCommand({
            id: 'open-claude-chat',
            name: '打开 Claude Chat',
            callback: () => this.activateView()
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
