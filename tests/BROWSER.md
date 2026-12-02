# 离线宿主冒烟测试（可选）

运行前需要 Node.js、桌面 Chrome 或 Chromium。以下命令从本仓库根目录运行；只有准备依赖和测试素材时需要联网。浏览器运行在临时配置中，使用本地的正式版 Bilibili Evolved 2.12.0、本地 Lodash 和模拟登录状态。页面请求全部拦截，WebSocket 关闭，测试不访问真实直播间、不消耗硬币，不需要登录。

```sh
npm install --prefix tests --no-save --package-lock=false playwright-core@1.65.2
curl -fL https://raw.githubusercontent.com/the1812/Bilibili-Evolved/948a293a72c21cca4fe58c78c944e23b0cb07b4f/dist/bilibili-evolved.user.js -o tests/bilibili-evolved.user.js
curl -fL https://raw.githubusercontent.com/lodash/lodash/4.17.21/dist/lodash.min.js -o tests/lodash.min.js
```

用环境变量 `CHROME_PATH` 指向本机的 Chrome/Chromium 可执行文件，例如 Linux 中 `export CHROME_PATH="$(command -v chromium)"`，或在 PowerShell 中 `$env:CHROME_PATH=(Get-Command chrome.exe).Source`（若未加入 PATH 则直接填本机安装路径）。Windows PowerShell 如将 `curl` 识别为别名，请使用 `curl.exe`。

```sh
node tests/browser-smoke.mjs tests/bilibili-evolved.user.js tests/lodash.min.js dist/live-prediction.js
```

脚本先校验两个外部素材的 SHA-256，避免误用不同版本；不限制第三个参数的哈希，以便检验本地重新构建的组件：

| 素材 | SHA-256 |
| --- | --- |
| 正式版宿主脚本 | `4fab083874ac845fa0a488cb180a5df9314e1dcc509fa857a81dd47746e096c5` |
| Lodash 4.17.21 | `a9705dfc47c0763380d851ab1801be6f76019f6b67e40e9b873f8b4a0603f7a9` |

通过条件：由宿主「设置 → 功能库 → 本地浏览」导入组件，刷新后从「功能」点开面板；取消后 0 个模拟 POST、确认后恰好 1 个；个人历史可见，切房后旧题消失，清除模拟 Cookie 再刷新后提示登录，页面无未处理异常。终端输出 `PASS` 且退出码为 0。测试不验证真实站点的接口可用性，测试用宿主、Lodash 和 Playwright 均不随组件分发。
