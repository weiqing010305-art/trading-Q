# trading-Q · 金衡看盘

Windows 本地只读看盘工具，默认使用 MT5 XAUUSD。支持结构分析、历史回放、PA_Agent 诊断和多市场行情。

## 结构分析教程

- [金衡结构识别图解 · PDF](docs/金衡结构识别图解.pdf) 可在线阅读或打印。第 16 页汇总了各标记的确认和消失条件。
- [金衡结构识别图解 · 互动版](docs/金衡结构识别图解.html) 请点击 **Download raw file** 下载，再用浏览器打开。点击图中字母可定位到对应 K 线，也可以逐根回放。

教程使用金衡原生主图的黄金 M15 历史回放截图。互动版内置 14 组共 347 帧，约 15 MB，无需连接 MT5。点击「示例帧」可回到 PDF 对应画面。第 6、8、10 至 12 页介绍的新增 ICT 图层需要 `goldwatch/static/ict.js`。当前仓库的看盘程序尚未包含该模块，两份教程均可独立使用。

## 启动

在仓库根目录使用 Python 3.12 和 PowerShell。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\start_goldwatch.cmd
```

打开 http://127.0.0.1:8876/ 。MT5 需预先启动并登录，安装路径可通过 GOLDWATCH_MT5 设置。右上角设置可以切换数据源及品种。TradingView 另需 tvDatafeed 且受网络和授权限制。

历史文件、测试行情、数据库、个人配置和密钥未包含。历史回放需自行准备 data/mt5/gold_20y/XAUUSD_{周期}.parquet，字段为 time（秒）、open、high、low、close、tick_volume。依赖本地行情的测试需要对应数据。

详见 [使用说明](goldwatch/README.md)。第三方代码和许可见 [PA_Agent](goldwatch/vendor/PA_Agent/LICENSE) 和 [AlphaMaster](AlphaMaster/LICENSE)。
