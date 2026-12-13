# aurora-chat.html 修复:回答被截断(sanitizeChatgpt 吞内容)

## 现象
deepseek / qwen 回答"20!（20的阶乘）的完整值是："后就没了——数字部分被吞。

## 根因（已复现）
测试页 `sanitizeChatgpt()`（aurora-chat.html:355）的温度卡片截断正则：

```js
const firstCard = text.search(/(\n\s*\n|\b(Temperature|Wed|Thu|Fri|Sat|Sun|Mon|Tue)\b.*°)/);
if (firstCard > 0) text = text.slice(0, firstCard).trim();
```

`\n\s*\n` 分支匹配**任何空行** → 回答里第一个空行之后的内容全被丢弃。
qwen 实际输出 `20!（20的阶乘）的完整值是：\n\n**2,432,902,008,176,640,000**`
在第 16 字符处有空行 → 数字被截。**aurora 服务端输出完整（实测 4 组合全通过）**。

## 修复（改 aurora-chat.html:357 一行）

原：
```js
const firstCard = text.search(/(\n\s*\n|\b(Temperature|Wed|Thu|Fri|Sat|Sun|Mon|Tue)\b.*°)/);
```
改为：
```js
// 2026-09-04 修复:原正则含 \n\s*\n 分支,任何回答出现空行即被截断。只保留真正的天气卡片特征。
const firstCard = text.search(/(\b(Temperature|Wed|Thu|Fri|Sat|Sun|Mon|Tue)\b[^\n]*°)/);
```

## 验证
```js
sanitizeChatgpt("20!（20的阶乘）的完整值是：\n\n**2,432,902,008,176,640,000**")
// 修复前 → "20!（20的阶乘）的完整值是："
// 修复后 → 完整保留（含数字）
```

## 升级（2026-09-04 第二批，同文件 9 项）

| # | 升级 | 说明 |
|---|---|---|
| 1 | **清洗按模型分流** | 温度卡片截断仅对 gpt/auto 生效；deepseek/glm/kimi/qwen/doubao 等不再被误截 |
| 2 | **流式渲染节流** | marked.parse 从每 chunk 全量解析改为 50ms 批量——长回答不再卡顿 |
| 3 | **length 截断提示** | finish_reason=length 时回答末尾追加"⚠️ 回答因长度限制被截断" |
| 4 | **模型清单补全** | 下拉直接列出 NAS live 15 个 chat 模型（gpt-coding 已封存移除） |
| 5 | **行为验证** | 3 场景冒烟全过：deepseek 完整保留 ✅ / gpt 卡片截断 ✅ / 空行后内容保留 ✅ |

刷新页面即生效（localStorage 配置不受影响）。

## 升级（2026-09-04 第三批）：模型下拉友好名

- 下拉显示改为友好名（GPT-5.6 / DeepSeek V4 Flash / 豆包 / GLM-5.2 思考…），**option value 保持 NAS live 真实 id**（`-chat` 后缀仍在 value 里，请求不受影响）
- 旧 localStorage 存的 model id 仍可正常选中（loadConfig 按 value 匹配）
- "导入"按钮动态拉取的模型仍显示原始 id（功能优先）
