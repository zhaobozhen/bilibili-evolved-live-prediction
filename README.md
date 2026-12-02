# Bilibili Evolved · 直播预言

在桌面直播间的 **功能 → 直播预言** 打开竞猜面板，查看题目、两方人数和占比、倒计时、预估奖励、硬币余额和最近的个人记录。入口旁的圆点表示有正在进行的预言。**选择答案不会扣币**：确认题目、答案和门票后，组件才会向哔哩哔哩提交一次。

从直播间打开底部预言面板，在左右两个选项中选择。第一项对应蓝色，第二项对应粉色；横条两端显示票数，悬停可看百分比，无人投票时显示空条。上下滚动题目时，余额、「了解硬币」和「预言历史」始终在底栏。面板随直播间或 Bilibili Evolved 夜间模式切换，缺少主题标记时跟随系统。以下为真实宿主中的模拟数据：

<img src="docs/light.png" width="320" alt="浅色模式下的直播预言面板"> <img src="docs/dark.png" width="320" alt="深色模式下的直播预言面板">

## 安装

1. 先安装并启用 [Bilibili Evolved v2](https://github.com/the1812/Bilibili-Evolved#安装)。如果装过原版独立油猴脚本，请先将原版关闭。
2. 打开 Bilibili Evolved **设置 → 功能库 → 链接添加**，粘贴下面的组件直链。也可以下载[组件文件](https://raw.githubusercontent.com/zhaobozhen/bilibili-evolved-live-prediction/main/dist/live-prediction.js)，用同一界面的 **本地浏览** 安装。不要把它作为新的油猴脚本安装。

   ```text
   https://raw.githubusercontent.com/zhaobozhen/bilibili-evolved-live-prediction/main/dist/live-prediction.js
   ```

3. 刷新桌面直播间，点击左侧 **功能 → 直播预言**。支持数字房间号及 `/blanc/房间号`。查看个人数据和参与需要登录自己的 B 站账号；无需 API Key，不要把 Cookie 或 Token 填到任何地方。

已安装旧版时，可用同一链接再次添加并刷新，无需先卸载。

这是第三方组件，不在官方功能库的搜索列表中；与哔哩哔哩和 Bilibili Evolved 均无官方关联。

## 使用与卸载

- 面板展开时约每 4 秒刷新，收起时约每 20 秒检查活动；切到后台暂停轮询。打开确认页时不会因为列表轮询而替换你正在确认的选项。
- 支持手动参与，不会自动选择或重复提交。页面换房、票价或答案变化、截止、余额不足时不提交。请求超时可能意味着服务端已收到操作，先查「预言历史」，**不要刷新后反复提交**。预估硬币以实际结算为准。
- 只使用浏览器现有登录态向 B 站发请求，不保存或上传登录凭据。接口若不再接受网页请求，组件会提示失败，不伪装移动设备、不绕过访问限制。
- 在 **设置** 中关闭或卸载「直播预言（竞猜）」并刷新，即可恢复原页面；卸载不会撤销已经提交的参与记录。

## 开发

组件源码在 `feature/`，可安装文件在 `dist/live-prediction.js`。测试使用 Node.js 自带的测试框架；下面的命令以 Node.js 26 和 pnpm 10.3.0 为例。构建使用上游固定提交的 registry webpack 配置，不修改 Bilibili Evolved 本体或依赖锁文件。

从本仓库根目录运行：

```sh
node --test tests/model.test.mjs
git clone https://github.com/the1812/Bilibili-Evolved.git ../Bilibili-Evolved
git -C ../Bilibili-Evolved checkout --detach 86598db6945f9022816bc143d3eafb2952464129
pnpm --dir ../Bilibili-Evolved install --frozen-lockfile
pnpm --dir ../Bilibili-Evolved/registry install --frozen-lockfile
node build.cjs ../Bilibili-Evolved
```

测试不需要真实账号，不会花费硬币。要复现从功能库导入到卸载的完整流程，可运行[离线浏览器测试](tests/BROWSER.md)。[本次验收记录](VERIFICATION.md)列出了构建版本、结果及脚本哈希。预言接口不是稳定的公开 API，模拟测试不代表某个账号或某场直播一定能参与。

## 来源

基于 [maclve 的「B站直播预言（竞猜）网页版」v1.0.1](https://greasyfork.org/scripts/605089)，许可为 MIT。原版提供玩法、接口和字段依据，本版改为 Bilibili Evolved 原生功能入口和独立组件。详见 [LICENSE](LICENSE)。
