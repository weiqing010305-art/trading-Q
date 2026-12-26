# 金衡 Trading-Q｜终端界面精修

## 快捷操作

- 按 **Ctrl K** 或点击「快捷命令」搜索功能、周期和常用标的。用上下键选择，Enter 执行，Esc 关闭。搜索在本地进行，选择标的后沿用现有行情接口。
- 桌面标题栏显示末根 K 线的价格、相对本根开盘价的涨跌幅、高低区间和北京时间开盘时间。移动端在标的代码下显示行情状态。浏览历史时隐藏末根报价，避免与光标所在 K 线混淆。
- 在市场总览中点星号收藏标的，自选保存在当前浏览器。点击最新价或涨跌幅可依次切换降序、升序和原始顺序。可选每页 10 条、20 条或全部，涨跌统计覆盖筛选后的所有页。
- 拖动底部图表标签换序，键盘聚焦标签后也可以用 Alt 加左右方向键。通过工作区保存当前布局。悬停右下角的消息可展开通知。

[主图](ui-preview/final-desktop-chart.png) · [快捷命令](ui-preview/final-desktop-commands.png) · [市场总览](ui-preview/final-desktop-market.png) · [手机视图](ui-preview/final-mobile-chart.png)

交互实现位于 `goldwatch/static/terminal-ui.js` 和 `terminal-ui.css`。TanStack Table Core、Floating UI DOM 和 NumberFlow 打包为本地脚本，启动看板无需 npm 或 CDN。组件版本与许可证见 [LICENSES.txt](../goldwatch/static/vendor/terminal/LICENSES.txt)。命令面板、叠层通知和标签排序使用原生 DOM。

如需重建组件包，请将 `goldwatch/static/vendor/terminal/entry.mjs` 复制到空的临时目录，在该目录执行以下命令，再将生成的 `ui.js` 放回入口文件旁。升级包时同步更新许可证。

```powershell
npm install --ignore-scripts --no-audit --no-fund @tanstack/table-core@8.21.3 @floating-ui/dom@1.8.1 @floating-ui/core@1.8.1 @floating-ui/utils@0.2.13 number-flow@0.6.2 esm-env@1.2.2 esbuild@0.25.12
npm exec -- esbuild entry.mjs --bundle --minify --format=iife --global-name=TerminalUI --outfile=ui.js
```

## 界面基础

基于上游 `5a0636e335399b22b29c2a827f42c93174392aa0` 的独立副本。本次以显示层为主，额外将原有固定服务端口改为可配置环境变量（默认8876不变），确保独立副本的页面、同源校验和 MCP 桥接均使用8877。不改变交易/回测计算、行情读取、PA/ICT 结构推导、原有 API、认证逻辑或模拟成交规则。保持原有深色终端和金色品牌，涨跌仍由原有红绿语义表达。

## 使用的设计参考
- [Chris · de-ai-ui](https://github.com/tinydesign-wq/chris-skills)：模块使用 8px 间距节奏、灰阶表面、控制色彩面积、简化边框和字号。
- [Impeccable](https://github.com/pbakaus/impeccable)：以 Operate（专业工具）模式设计；优先可扫描性、操作状态、键盘焦点、窄屏和实际浏览器验证。
- [Anthropic frontend-design](https://github.com/anthropics/skills/tree/main/skills/frontend-design)：拒绝无意义的发光、通用卡片式排版与装饰性视觉；本项目让真实图表而非装饰主导。未安装新前端框架或远程字体。

## 具体改动
1. 统一顶栏、工作区、工具栏、价格轴、图表窗口和多图标签的层级、间距、数字字形与焦点状态。
2. 图表窗口增加基于已有状态的行情来源提示（实时 MT5 / MT5 行情 / 历史行情 / 回放 / 等待 / 缓存），不会将历史样本误标为实时。
3. 市场总览提高表格密度；报价采用清晰等宽数字，状态通过小圆点、文字区分；保留原有筛选、排序与全部列。
4. 指标、因子研究、回测、Pine 编辑器、PA 诊断、简报、预警及回放工具表面统一为中性深灰，减少蓝灰色混用。
5. AI 面板使用明确的图表上下文、简洁建议列表、正常焦点与输入框边界，保留付费请求数与模型发送内容提醒。
6. 390px 窄屏继续可用，工具栏及市场表格仍保有原来的独立横向滚动。

新主题集中在 `goldwatch/static/terminal-polish.css`；入口 `index.html` 最后加载它。所有绘图与研究功能仍调用原 JS 逻辑。

## 验证
- 8 组原生 Node 测试共 90 项通过（图表、足迹、ICT、研究、Pine、模拟交易、结构、指标）。
- `node --check` 通过三份修改的 JS。
- Chromium/Edge 无头浏览器，1440×900 与 390×844：图表正常绘制、周期切换、市场总览与筛选、研究弹窗、AI 面板展开/关闭，页面无 JS 异常。
- 截图在 [ui-preview](ui-preview)，行情均为**合成测试数据**，不是实盘报价或真实回测结果。
- 验证脚本 `goldwatch/check_ui_polish.py` 通过独立本机 HTTP 服务和隔离的合成响应，不访问 MT5、外部行情、飞书或模型服务。

## 本地运行
在新目录创建自己的虚拟环境，以避免与旧项目混用。使用附带的 `start_goldwatch_refined.cmd`，默认监听本机端口 8877，不与旧版默认 8876 冲突。服务启动后自动打开 http://127.0.0.1:8877/。关闭时双击 `stop_goldwatch_refined.cmd`，或关闭该服务窗口。独立启动器设置 `GOLDWATCH_PORT=8877`；如另行启动 MCP 桥接，也需使用同一环境变量。

若希望历史回放，须另行提供原 README 规定的本地历史文件。默认不把旧项目私有模型密钥、行情数据库或用户配置复制到该目录。模型使用前仍需用户自行确认模型设置和费用。

