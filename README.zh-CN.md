# LeafRelink

[English](README.md)

在浏览器中核对并迁移 EPUB 高亮。并排查看旧版选文与新版候选位置，辨认哪些高亮可以迁移、哪些需要确认、哪些在新版中已找不到。

## 快速开始

安装 Node.js 24 和 npm 后，在项目目录运行：

```sh
npm ci
npm run dev
```

打开 Vite 显示的本地地址，通常是 `http://localhost:5173`。可在页面顶部切换为 **简体中文**，然后点击 **试用示例**。该示例包含两条可靠匹配、一条有重复候选的高亮，以及一条已删除的段落。打开重复的高亮并比较两处候选，选择响铃之后出现的那一处。

点击 **带高亮的 EPUB 副本** 下载含三处高亮的新版副本。**HTML 报告**会记录四条审阅结果，包括删除的段落。

也可以下载[示例文件](examples/README.md)，通过三个文件选择框复现同一组结果。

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

## 开源协议

LeafRelink 采用 [MIT 协议](LICENSE)。静态构建包含 [ZIP.js 的协议与版权声明](THIRD-PARTY-NOTICES.txt)。
