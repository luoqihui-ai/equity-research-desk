# 金融投研工作台

**[打开在线工作台 ↗](https://luoqihui-ai.github.io/equity-research-desk/)**　免登录 · 支持手机和电脑 · 无需安装

宁德时代的动力电池和储能电池毛利率都下降了，为什么公司整体毛利率却上升了？打开工作台，从这个问题开始，沿着图表一步步查回年报。

[![金融投研工作台，点击进入在线体验](docs/workspace.png)](https://luoqihui-ai.github.io/equity-research-desk/)

## 第一次体验

1. 在「投研主管」点 **查看拆解**。手机上先点「打开投研主管」。表格把毛利率变动分成收入占比变化和各组毛利率变化两部分。
2. 点「其余业务合计」一行里的 **+1.969**，查计算依据和对应年报页。这个数字只代表组内影响，还要计入占比变化的影响。
3. 切到 **同行比较**，对照宁德时代、比亚迪、亿纬锂能。切换到动力电池口径，看看哪些数据需要进一步核对。
4. 点 **发起研究**，确认资料后开始。可以暂缓或追加拆解、收藏成果、写笔记，稍后从同一浏览器继续。

## 在线体验和本机使用

| | [在线体验](https://luoqihui-ai.github.io/equity-research-desk/) | 本机运行 |
| --- | --- | --- |
| 数据 | 三家公司公开年报样例、三家虚构公司的示例表格 | 还可导入获授权的 CSV、XLSX |
| 分析 | 按公司和截至日期读取预先计算的结果 | Python 按导入资料计算，支持任务恢复 |
| 记录 | 保存在当前浏览器，清除网站数据会丢失 | SQLite 持久化，按浏览器会话区分工作空间 |

在线版不接收私人文件，不调用大模型。投研团队展示样例任务，查询基于已有数据和规则。请勿在公开体验页填写敏感内容。样例用于演示研究方法，不提供实时行情或投资建议。

## 在本机运行

使用 Python 3.12、Node.js 26 和 npm。在 macOS 上下载源码后，在仓库根目录运行以下命令。

```bash
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
(cd frontend && npm ci)
bash scripts/start.sh
```

保留终端窗口，访问 [本机工作台](http://127.0.0.1:3216/)。依赖装好后也可以双击 `打开投研工作台.command`。本机服务只监听回环地址。请保留浏览器 Cookie 和 `data/runtime/`，并先用[虚构样表](docs/样例导入.csv)核对导入流程。

## 验证与复现

```bash
(cd backend && .venv/bin/python -m pytest -q)
(cd frontend && npm run check && npm run lint && npm test -- --run)
```

如需单独复现在线版，先停止本机前端，再执行以下命令。脚本只读取仓库内的公开样例和经过校验的虚构样表。

```bash
backend/.venv/bin/python scripts/build-demo-data.py
cd frontend
npm run build:pages
npx playwright install chromium
node check-pages.mjs
```

静态产物位于 `frontend/out/`，访问路径为 `/equity-research-desk/`。`node check-pages.mjs --live` 可在已发布的网址验证研究、证据、收藏与笔记流程。
