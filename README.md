# Obsidian Claude Bridge

在 Obsidian 内与 [Claude Code](https://docs.anthropic.com/en/docs/claude-code) 对话。自动读取当前笔记作为上下文，支持流式输出和快捷操作。

![Plugin Type](https://img.shields.io/badge/plugin-custom_view-blue)
![Platform](https://img.shields.io/badge/platform-desktop%20only-lightgrey)
![Version](https://img.shields.io/badge/version-2.0-blue)

## 功能

- **自动上下文** — 自动将当前打开的笔记内容发送给 Claude，无需手动复制粘贴
- **流式输出** — Claude 回复打字机效果实时渲染，不用等完整结果
- **快捷操作** — 一键 分析笔记 / 总结要点 / 解释概念 / 改写
- **会话连续性** — `--continue` 保持对话上下文，可随时开启新对话
- **选中发送** — 编辑器内选中文本 → `Ctrl+P` → `将选中文本发送给 Claude`
- **Markdown 渲染** — 回复支持代码高亮、表格、引用块、列表
- **上下文开关** — 可随时切换是否包含当前笔记内容

## 要求

- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code/overview) 已安装且在 PATH 中
- Obsidian Desktop (v1.0.0+)

## 安装

### 从源码

```bash
git clone https://github.com/Towns-rong/obsidian-claude-bridge.git .obsidian/plugins/claude-bridge
```

重启 Obsidian，在 设置 → 第三方插件 中启用 "Claude Bridge"。

### 手动

下载 `main.js`、`manifest.json`、`styles.css`，放入 `<vault>/.obsidian/plugins/claude-bridge/`。

## 使用

1. 点击左侧边栏消息图标，或 `Ctrl+P` → "打开 Claude 对话"
2. 直接提问，当前笔记自动作为上下文（可点 📄 按钮关闭）
3. Enter 发送，Shift+Enter 换行
4. 回复流式实时渲染
5. 点击代码块复制内容
6. 点击 "＋ 新对话" 开始新会话

## 快捷操作

工具栏提供四个一键按钮：

| 按钮 | 发送的指令 |
|------|-----------|
| 分析笔记 | 分析笔记的主要内容、结构和逻辑脉络 |
| 总结要点 | 以要点形式总结笔记的核心内容 |
| 解释概念 | 解释笔记中涉及的核心概念 |
| 改写 | 优化笔记表达，使其更清晰有条理 |

## 选中文本发送

在编辑器中选中文本 → `Ctrl+P` → "将选中文本发送给 Claude"，选中内容连同当前笔记名一起发送。

## 原理

```
用户输入 → 自动拼接当前笔记内容 → spawn("claude", ["-p", "--output-format", "stream-json", "--continue"])
→ stdin 传入完整 prompt（避免参数编码问题）→ 解析 stream-json 事件 → 流式渲染 Markdown
```

## 更新日志

### v2.0.0
- **新增** 自动读取当前笔记作为上下文（可开关）
- **新增** 流式输出（`--output-format stream-json`），打字机效果实时渲染
- **新增** 快捷操作按钮（分析笔记、总结要点、解释概念、改写）
- **新增** "将选中文本发送给 Claude" 命令
- **新增** `shell: true` spawn 模式，提升兼容性
- **修复** 中文输入编码问题（改用 stdin 传入 prompt 替代 argv 参数）
- **改进** UI：笔记指示器、上下文状态徽章、自动调整输入框高度

### v1.0.0
- 初始发布：基本对话功能，Markdown 渲染，会话连续性

## 限制

- 仅限桌面端（依赖 Node.js child_process）
- 同时在不同终端运行 `claude` CLI 可能与会话冲突

## 许可

MIT
