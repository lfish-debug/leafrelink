# <img src="public/leafrelink.png" width="40" alt=""> LeafRelink

[![MIT 协议](docs/media/mit.png)](LICENSE) [![Node.js 24](docs/media/node.png)](package.json) [![持续集成](https://github.com/lfish-debug/leafrelink/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lfish-debug/leafrelink/actions/workflows/ci.yml)

**在新版 EPUB 中找回高亮，逐条核对位置，再保存带标记的副本。** 全程在浏览器中完成。

[在线体验](https://lfish-debug.github.io/leafrelink/) · [快速开始](#快速开始) · [下载示例文件](examples/README.md) · [English](README.md)

[![中文深色界面中已确认的高亮及新旧版对照](docs/media/review-zh.png)](docs/media/review.gif)

[观看 12 秒操作演示](docs/media/review.gif) · [查看两处候选的对照截图](docs/media/review.png)

## 快速开始

打开[在线演示](https://lfish-debug.github.io/leafrelink/)，在页面顶部选择 **简体中文**，点击 **试用示例**。也可以在本机运行。

安装 Node.js 24 和 npm 后，在项目目录运行：

```sh
npm ci
npm run dev
```

打开 Vite 显示的本地地址，通常是 `http://localhost:5173`。可在页面顶部切换为 **简体中文**，然后点击 **试用示例**。该示例包含两条可靠匹配、一条有重复候选的高亮，以及一条已删除的段落。打开重复的高亮并比较两处候选，选择响铃之后出现的那一处。

点击 **带高亮的 EPUB 副本** 下载含三处高亮的新版副本。**HTML 报告**会记录四条审阅结果，包括删除的段落。

也可以下载[示例文件](examples/README.md)，通过三个文件选择框复现同一组结果。

## 适用场景

拿到一本书的修订版后，你想知道旧版的高亮还能在哪里找到。LeafRelink 会展示旧版上下文和新版候选位置，并在报告中保留缺失条目。示例中，提到灯笼的句子出现了两次。旧版笔记提及钟声，帮助你选中第二处。

[Calibre](https://manual.calibre-ebook.com/viewer.html) 可以随 EPUB 保存高亮和笔记。[Foliate](https://github.com/johnfactotum/foliate) 和 [Thorium Reader](https://github.com/edrlab/thorium-reader) 提供阅读和批注功能。LeafRelink 专注于核对同一本书的两个版本，生成独立的带标记副本和审阅记录。

## 对照自己的书籍

1. 在 KOReader 中打开旧版，进入「导出高亮」或「导出高亮和笔记」。在「选择格式和服务」中启用 JSON，再选择「导出当前书籍的所有笔记」或「从当前书籍导出」。菜单名称因版本而异。
2. 在 LeafRelink 中选择旧版 EPUB、新版 EPUB 与单书高亮 JSON，点击 **对照两个版本**。
3. 审阅结果并确认要迁移的位置，或跳过无需写入副本的高亮。人工决定可以撤销。
4. 下载 EPUB 副本或审阅报告。刷新页面会清空当前比较结果。

| 下载项 | 内容 |
| --- | --- |
| 带高亮的 EPUB 副本 | 将可靠或已确认的高亮直接标记在新版副本正文中。 |
| HTML 报告 | 独立文件，按当前界面语言显示审阅决定、选文和笔记。 |
| 审阅 JSON | 含格式版本、审阅决定、匹配证据和笔记，便于工具读取。 |
| 仅含计数的 JSON | 各状态的数量，省去书名、路径、选文和笔记。 |

适用于**可读取的流式 EPUB**和单书高亮。文字匹配支持 Unicode 组合形式和空白差异，改写过的段落可能仍无法匹配。暂不支持受阅读限制或固定版式的 EPUB。可读取的签名 EPUB，以及检测到活动内容或远程资源的 EPUB，可以导出审阅报告，无法生成高亮副本。

文件和比较结果在设备上的浏览器内存中处理，浏览器只保存语言和主题偏好。完整报告含选文与笔记，需要分享概况时可以使用仅含计数的 JSON。

## 匹配原理

1. [EPUB 读取模块](src/epub.ts) 用 ZIP.js 读取包文件并按阅读顺序提取正文。[JSON 导入模块](src/annotations.ts) 读取选文、可选笔记和章节名。
2. [Web Worker](src/match-worker.ts) 在规范化后的段落中搜索选文。可靠匹配要求两版均只有一处命中，选文至少含 12 个字母或数字，且上下文相符。重复或过短的选文需要人工审阅。
3. [高亮写入模块](src/mark.ts) 将选中位置映射回 XHTML 文本节点。重叠区域合并显示，[审阅报告](src/report.ts)保留每条决定。

## 常见问题

**可以手工准备选文吗？** 将以下内容保存为 UTF-8 JSON 文件。每条选文还可附加 `note` 和 `chapter`。

```json
{
  "format": "leafrelink-highlights",
  "version": 1,
  "entries": [{ "text": "The tide ledger belongs beside the west window." }]
}
```

**为什么会出现未匹配的高亮？** 新版可能删除或改写了原文。请核对旧版文件和选文内容。跨段落的选文可以拆成多条再试。

**高亮保存在哪里？** 副本直接在正文中标记选文。笔记和审阅决定保存在报告里。阅读器的主题可能影响高亮显示。

**文件大小有什么限制？** 每本 EPUB 压缩后最多 64 MiB，解压后最多 256 MiB，归档条目最多 10,000 个，单章最多 8 MiB，提取的正文最多 16 MiB。批注 JSON 最多 4 MiB、2,000 条。

## 兼容性

测试使用 KOReader 2026.07.1 的 JSON 导出器和模拟阅读器服务生成输入文件，真机测试仍待完成。两版示例和带高亮的副本均通过 EPUBCheck 5.4.0。SumatraPDF 3.6.1 成功打开副本，MuPDF 1.28.6 渲染出三处高亮。两者均提示 EPUB 版本识别问题，SumatraPDF 还记录了一条读取警告。

## 构建和测试

```sh
npm run build
npm test
```

构建会检查 TypeScript，并将静态站点写入 `dist/`。可将该目录部署到静态服务器，或在项目目录运行 `npm exec vite -- preview` 进行本地预览。

浏览器测试需要先构建。使用 Playwright 下载的 Chromium 时，运行以下命令：

```sh
npx playwright-core install chromium
npm run test:browser
```

使用 Firefox 时，运行 `npx playwright-core install firefox`，将环境变量 `LEAFRELINK_ENGINE` 设为 `firefox`，再运行 `npm run test:browser`。

也可以将 `LEAFRELINK_BROWSER` 设为本机 Chromium 系浏览器的可执行文件路径，再运行 `npm run test:browser`。例如在 PowerShell 中：

```powershell
$env:LEAFRELINK_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run test:browser
```

浏览器测试覆盖样例审阅、导出文件核验、无效输入和语言切换。EPUB 读写使用 ZIP.js，段落匹配在 Web Worker 中运行。

## 参与贡献

请参阅[贡献指南](CONTRIBUTING.md)、[更新记录](CHANGELOG.md)和[安全政策](SECURITY.md)。

## 后续计划

验证更多 KOReader 版本的真机导出，检查更多桌面阅读器中的高亮效果，并探索跨会话恢复审阅决定的方式。

## 开源协议

LeafRelink 采用 [MIT 协议](LICENSE)。静态构建包含 [ZIP.js 的协议与版权声明](THIRD-PARTY-NOTICES.txt)。
