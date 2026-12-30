# Reproduce the UI message samples

The [three SSE files](../../examples/) are responses from `streamText(...).toUIMessageStreamResponse()` using a deterministic `MockLanguageModelV3`. The model sends the same argument spelling in both the deltas and its tool-call record. There is no tool implementation, real model connection, credential or recorded user data.

The HTML page, tests and command-line checks do **not** need these packages. This optional lab pins `ai@7.1.23` and `zod@4.6.7`. With Node.js 22.13+ or 24, start at the repository root.

```sh
cd dev/ai-sdk
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Installing downloads packages from the npm registry. The test then regenerates all three streams in memory and compares the UTF-8 text, including the blank line after `[DONE]`. To intentionally replace the fixtures, run `npm run fixtures` here, then `node build.cjs` at the root and inspect the diff.

| Mode | Input schema | Expected observation |
| --- | --- | --- |
| `numbers` | JSON Schema with a numeric ID | The second input changes from `9007199254740993` to `9007199254740992`. |
| `strings` | JSON Schema with a string ID | Both IDs keep their digits. Whitespace between members changes. |
| `defaults` | Zod object with `trim()` and `default(false)` | The first locker is trimmed and `notify` is added. The other call already provides that field. |

These observations describe the pinned test setup. Different models, validation functions and SDK versions can emit different streams. Tool-call text earlier in the pipeline may already have been normalized.

## 中文复现步骤

这是一个可选实验，使用模拟模型，不需要模型密钥。三个样例都由真实 SDK 的界面消息序列化过程产生。网页和常规检查均无需安装此目录的依赖。

使用 Node.js 22.13 以上版本或 24，从仓库根目录执行上面的命令。安装阶段访问 npm，随后 `npm test` 在内存中重新生成三份日志，逐一核对内容，包括 `[DONE]` 后的空行。数字示例有一次编号变化，字符串示例全部保留，校验示例会去掉首条柜号两端的空格并补入 `notify: false`。只在打算更新样例时运行 `npm run fixtures`。
