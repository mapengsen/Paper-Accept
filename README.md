# Accept paper

**简体中文** · [English](README.en.md)

**Accept paper** 是一款面向科研人员的 Chrome / Edge（Manifest V3）浏览器扩展，集成了**多平台论文稿件状态自动追踪**、**自定义大模型 API 智能选刊推荐**与**官方投稿要求（Guide for Authors）网址直达**三大核心能力。零构建步骤，纯原生 ES Modules，本地加密存储，可直接加载使用。

---

## 核心功能

### 1. 多平台稿件状态追踪
- **统一状态看板与时间线**：自动将不同出版社的审稿状态归类为「已投稿 / 编辑处理 / 审稿中 / 待决定 / 需修改 / 已接收 / 已拒稿 / 已撤稿」，按期刊或阶段分组展示，展开即看完整状态变更时间线与停留天数。
- **审稿进度解析**：自动提取 Elsevier 等平台的邀请 / 接受 / 完成审稿人数进度。
- **后台定时同步与桌面通知**：支持 1h / 4h / 12h / 24h 定时后台轮询，状态变更即弹出桌面通知并更新扩展角标；首次同步静默建库，新稿件按 30 天窗口提醒，ScholarOne 与 IEEE Author Portal 跨平台自动去重，Reject & Resubmit 重投自动关联旧稿件。
- **免登录直连追踪**：
  - **Elsevier**（`track.authorhub.elsevier.com` 确认邮件追踪链接 / UUID）
  - **APS**（Physical Review 系列：稿件号 + 作者姓）
  - **IOP Publishing**（稿件号）
- **账号与会话自动同步**：支持 ScholarOne（IEEE / Wiley / Taylor & Francis / SAGE / BMJ / mc03 / mc04）、IEEE Author Portal (Research Exchange)、IEEE PaperCept、IFAC PaperPlaza、Editorial Manager、Springer Nature SNAPP、MDPI SuSy、Wiley Author Services、AIP PeerX-Press、SIAM、AGU GEMS、TCCT CMS（CCC / CCDC）。
- **任意投稿网站通用识别**：打开 OJS、eJournalPress 或任意表格型投稿系统页面，点击工具栏 Accept paper 图标即可一键识别并追踪页面稿件；同时支持手动登记任意平台稿件。
- **多格式导出**：一键导出全部稿件与状态时间线为 **Markdown** 或 **CSV**。

### 2. AI 智能选刊推荐（接入你自己的大模型 API）
- **多厂商大模型自由配置**：内置 **OpenAI、DeepSeek、Anthropic Claude、Google Gemini、硅基流动 (SiliconFlow)、通义千问 (DashScope)、Moonshot Kimi、智谱 GLM、OpenRouter** 预设，并支持任意 **OpenAI 兼容接口 / 本地 Ollama / vLLM**；支持保存多套配置与一键「测试连接」。
- **精准论文匹配**：输入标题、摘要、关键词、学科领域、文章类型及约束偏好（期刊 / 会议、SCI / CCF 分区梯度、OA 与版面费偏好、审稿速度、排除已拒期刊），也可一键从「已追踪稿件」导入标题和摘要用于拒稿转投。
- **三梯度结构化推荐**：按「冲刺推荐 (Reach) / 精准匹配 (Best Fit) / 稳妥保底 (Safe Choice)」输出匹配分、契合理由、审稿风险与修改建议。
- **防幻觉官方元数据核验**：自动对照内置期刊/会议目录及 **OpenAlex / Crossref** 实时接口核验官方全称、ISSN、2 年引用影响力、OA 政策与 APC，杜绝编造期刊和失效链接。

### 3. 官方投稿要求网址直达 & AI 提炼投稿清单
- **三层网址解析引擎**：
  1. 内置 50+ 高频顶刊与顶会核验目录（覆盖计算机/AI、机器人与控制、电子工程、医学与生信、材料化学能源、物理数学及综合期刊），一键直达 **Guide for Authors / Instructions for Authors** 与 **投稿系统入口**；
  2. 实时检索 **OpenAlex / Crossref** 全球 20 万+ 期刊库，结合各大出版社官方 URL 规则自动推导投稿指南网址；
  3. 提供精准官网直搜兜底，绝不迷路。
- **AI 一键提取投稿要求清单**：对任意期刊点击「AI 提取投稿要求」，自动抓取官网投稿要求页面并提炼页数/字数限制、LaTeX/Word 模板、单盲/双盲审稿制度、必备投稿材料、图表与参考文献格式、APC 与常见形式审查雷区。
- **目标选刊收藏清单**：可将心仪刊物加入个人目标清单，随时打开投稿要求与投稿系统。

### 4. 安全、隐私与加密备份
- **本机 WebCrypto AES-GCM 加密**：投稿平台密码与大模型 API Key 均由浏览器生成的不可导出 AES-GCM-256 密钥（保存在本地 IndexedDB）加密后存储。
- **严格域名白名单**：账号凭据仅允许发往所属投稿平台的官方认证域名，杜绝越权发送；密码被平台拒绝一次后立即停止自动重试。
- **只读访问**：仅读取稿件状态页面，不会执行提交、修改或撤回操作。
- **PBKDF2 + AES-GCM 加密备份**：支持设置密码导出/恢复完整加密备份（含稿件时间线、收藏、账号与 API 配置），并支持一键彻底清除本机全部数据。

---

## 安装与使用

### 从源码加载（Chrome / Edge）
1. 克隆或下载本仓库：
   ```bash
   git clone https://github.com/mapengsen/Accept-paper.git
   ```
2. 在 Chrome 打开 `chrome://extensions`（或在 Edge 打开 `edge://extensions`）。
3. 打开右上角 **开发者模式 (Developer mode)**。
4. 点击 **加载已解压的扩展程序 (Load unpacked)**，选择本仓库根目录（包含 `manifest.json` 的目录）。
5. 扩展安装后会自动打开欢迎引导页：
   - 在 **「平台与账号」** 添加你的投稿平台或 Elsevier 追踪链接；
   - 在 **「设置与 API」** 填入你的大模型 API Key 并点击 **测试连接**；
   - 在 **「AI 选刊推荐」** 与 **「投稿指南库」** 体验智能选刊与投稿要求直达。

---

## 项目结构与开发

本项目采用纯 JavaScript（ES Modules + Manifest V3），无需打包工具，修改代码后在扩展管理页点击刷新即可生效。

```text
Accept-paper/
├── manifest.json                 # Manifest V3 扩展清单
├── _locales/                     # 中英双语清单文案
├── assets/brand/                 # 原创品牌 SVG 与多尺寸 PNG 图标
├── pages/
│   ├── quickpanel.html           # 工具栏弹窗界面
│   ├── workspace.html            # 完整工作台（5 大功能页签）
│   └── parser-sandbox.html       # Offscreen DOM 解析宿主
├── src/
│   ├── core/                     # 数据模型、状态分类、加密金库、备份编解码、安全请求、多语言
│   ├── connectors/               # 各出版社投稿系统连接器与通用表格检测器
│   ├── advisor/                  # 多厂商 LLM 网关、AI 选刊引擎、核验期刊目录、投稿要求解析器
│   ├── runtime/                  # Service Worker、后台调度、最小化登录窗口协调器
│   ├── injected/                 # 页面稿件检测器与登录助手脚本
│   └── views/                    # 设计系统样式与各页签前端控制器
├── scripts/
│   ├── generate-brand-icons.mjs  # 纯 Node 品牌 PNG 图标生成脚本
│   └── pack-extension.mjs        # 一键打包发布 zip
└── tests/                        # 原生 node:test 单元测试套件（零第三方依赖）
```

### 运行测试与打包
需要 Node.js 20+（无需 `npm install`）：

```bash
npm test       # 运行全部单元测试
npm run icons  # 重新生成品牌 PNG 图标
npm run pack   # 生成 dist/accept-paper-v1.0.0.zip 发布包
```

---

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
