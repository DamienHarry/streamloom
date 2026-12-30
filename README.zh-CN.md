# StreamLoom

**把一次工具调用追溯到原始事件。** 可以还原一份流式响应、对照不同模型接口的调用，也可以检查 Vercel AI SDK 交给界面的参数是否发生变化。下载后只需打开一个 HTML 文件。

[试查消失的末位](https://damienharry.github.io/DamienHarry/demos/streamloom/#sdk-zh) · [对照两份日志](https://damienharry.github.io/DamienHarry/demos/streamloom/#compare-zh) · [English](README.md) · [合成日志](examples/)

两个包裹的编号分别以 `992` 和 `993` 结尾，传给界面时却都变成了 `992`。如果检查工具先把两边都当作 JavaScript 数字读取，就会漏掉这次变化。

[![第二个包裹的原始片段以 993 结尾，最终输入以 992 结尾。点行号可以核对事件。](docs/sdk.zh-CN.png)](https://damienharry.github.io/DamienHarry/demos/streamloom/#sdk-zh)

## 用一份日志追查末位

打开下载的 [`index.html`](index.html)，点「AI SDK」。示例已内置，无需账号、联网或密钥。

1. 选调用 2，点「行 15 … 17」和「事件 9」，确认 `/id` 的最后三位是 `993`。
2. 关闭弹窗，点「行 19」。最终输入中是 `9007199254740992`。这两个数字转成 JavaScript `Number` 后相同。
3. 点「字符串编号」，两个编号都保留了各自的末位。用字符串传标识符时，要在首次转成数字之前约定格式。
4. 点「校验与默认值」。第一条记录去掉了柜号两端的空格，又补入 `notify: false`。这些变化是示例中预期的行为。

样例使用模拟模型，通过 Vercel AI SDK 7.1.23 生成。可以[在本机逐字节复现](dev/ai-sdk/README.md)。一份实际日志可以展示两个阶段的差异，无法单凭它判断是哪一段代码造成了变化。

## 柜号都对，为什么包裹送错了？

[试用柜号互换](https://damienharry.github.io/DamienHarry/demos/streamloom/#compare-zh)。A 是合成的 Chat Completions 响应，B 是合成的 Anthropic Messages 响应。

| 包裹编号 | A | B |
| --- | --- | --- |
| `9007199254740992` | A14 | B07 |
| `9007199254740993` | B07 | A14 |

单看 `/locker`，两边都是 A14 和 B07。单看 `/order/id`，两个编号也都出现了。选中两个字段才会发现搭配错了。上方的总数始终核对完整参数，三次调用中只有营业时间查询一致。[修好柜号](https://damienharry.github.io/DamienHarry/demos/streamloom/#fixed-zh)后，三次调用都能对应，顺序仍然发生了变化。

[![柜号、编号各自相同，合起来却能区分两次查询。](docs/compare.zh-CN.png)](https://damienharry.github.io/DamienHarry/demos/streamloom/#compare-zh)

再试[摄影棚预约](https://damienharry.github.io/DamienHarry/demos/streamloom/#studio-zh)。每一个单字段和任意一对字段的统计都相同。把棚号、灯光、时间合起来，四条预约全部不同。工具会先抵消完全匹配的调用，再从少到多尝试字段组合。只有检查过更小的组合，才会给出最小字段数。遇到计算上限则保留完整参数的比较结果，标明搜索范围。[算法与边界说明](docs/semantics.md)介绍了重复调用、数组、精度和搜索上限。

## 什么日志可以用？

| 原始格式 | 入口 | 如何定位 |
| --- | --- | --- |
| OpenAI Chat Completions | 单份检查、对照两份 | 按候选回答和工具序号分组，检查 `tool_calls` 结束原因。 |
| OpenAI Responses | 单份检查、对照两份 | 按输出序号分组，检查参数结束事件或已完成的函数调用。 |
| Anthropic Messages | 单份检查、对照两份 | 按内容块序号分组，检查对应的停止事件。 |
| Vercel AI SDK 界面消息流 | AI SDK | 在每个步骤内按 `toolCallId` 拼接 `tool-input-delta`，与 `tool-input-available.input` 对比。 |

使用原始 SSE 响应正文，保留顺序和分隔事件的空行。在「单份检查」里选择[交错调用示例](examples/interleaved.sse)，展开 `lookup_city` 的事件记录，点事件 2 回到原始数据行。两次调用以相反的顺序结束。要查看助手回复的文本或从 HAR 取出一份响应，可以先试 [LLM Stream Inspector](https://github.com/DamienHarry/llm-stream-inspector)。

## 在持续集成中使用

推荐 Node.js 22 或 24。以下三条命令只用内置模块，都应返回 0。一个文件名可改为 `-` 从标准输入读取。

```sh
node summary.cjs --check examples/interleaved.sse
node handoff.cjs --check examples/sdk-strings.sse
node compare.cjs --check --ignore-order examples/parcel-chat.sse examples/parcel-responses.sse
```

| 预期返回 1 的检查 | 原因 |
| --- | --- |
| `node handoff.cjs --check examples/sdk-numbers.sse` | 两次调用中有一次发生变化，转成普通数字会漏检。 |
| `node compare.cjs --check examples/parcel-chat.sse examples/parcel-messages.sse` | 仅一次匹配，双方各有两次未匹配。 |
| `node compare.cjs --check examples/parcel-chat.sse examples/parcel-cut.sse` | 末尾少一个空行，最后的关闭事件没有发出。 |

启用 `--check` 后，参数有变化或证据不足时返回 1。单份检查还会拦下诊断提示、无效调用、截断和找不到支持的调用的情况。默认检查调用顺序。只有调用互相独立时，才适合给 `compare.cjs --check` 加 `--ignore-order`。不加 `--check` 时，可读取的日志输出统计后返回 0。参数错误、无效 UTF-8、NUL 字节或超限文件返回 2。

## 范围与隐私

- 网页只在内存中读取日志，不执行工具、不访问模型、不向浏览器存储写入日志。真实日志可能有隐私信息。请优先使用合成或已脱敏的文件，留意扩展、剪贴板和下载目录。
- 导出仅含计数和固定标签，省略名称、编号、字段路径、参数值及原始行。计数仍可能透露工作量，分享前请检查。
- 每份输入最多 500,000 个 UTF-16 单元、200 次调用。对照模式每侧只检查一个回答中的客户端 JSON 函数。AI SDK 需要有步骤边界和输入片段的完整界面消息。
- 这些检查不能验证日志真伪、替代具体工具的参数校验、恢复未记录的事件或证明调用已执行。

测试与构建命令见[英文说明](README.md)。[MIT 许可](LICENSE)，独立项目。
