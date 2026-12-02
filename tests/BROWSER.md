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

通过条件：通过宿主「设置 → 功能库 → 本地浏览」导入组件，从「功能」点开面板。桌面下题目与状态并排，两个答案分列在 VS 两侧；顶部规则和底部「了解硬币」均能打开并返回。取消后 0 个模拟 POST，确认后只向模拟接口提交所选的那一题一次。还能从底部查看余额、进入个人历史并返回，换房、退出登录、卸载均不残留旧状态。终端输出 `PASS` 且退出码为 0。

测试在同一打开的面板上切换直播页的 `lab-style`、宿主的 `body.dark`（含 `integrated-dark`）以及浏览器系统偏好。它给页面加一条可能干扰题目的全局标题颜色规则，但不替组件填任何调色变量，检查实际浅／深背景与标题、正文、次文字、选中态、确认按钮的文字对比度（不低于 4.5:1）。

每题一条票数图：左蓝 A、右粉 B，宽度反映比例，两端始终显示原始票数而非百分比。测试按实际覆盖到的蓝／粉／空轨底色检查数字可读性，无障碍名称含两方票数与占比。模拟接口按正常轮询返回 288:432、0:0、10:0、0:10 再恢复 288:432，第二道题始终为已选择、等待结算的 156:624。同时用 360×440 窄视口和超长选项检查不产生横向溢出、卡片区可纵向滚动且底栏不跟随滚走。

如需对比截图，运行前设置环境变量 `SCREENSHOT_DIR` 指向一个测试输出目录（PowerShell 示例：`$env:SCREENSHOT_DIR='work/theme-after'`）。会从桌面 Chrome 截取同一界面的 `light.png` 和 `dark.png`，每张都包括可参与题、已选择的待结算题及底栏；同名文件会覆盖。这些都是模拟直播间，不是线上截图。测试不验证真实站点接口可用性，测试用宿主、Lodash 和 Playwright 均不随组件分发。
