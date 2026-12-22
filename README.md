# Paper Accept

**简体中文** · [English](README.en.md)

**Paper Accept** 是一款面向科研人员的 Chrome / Edge（Manifest V3）浏览器扩展，集成了**多平台论文稿件状态自动追踪**、**自定义大模型 API 智能选刊推荐**与**官方投稿要求（Guide for Authors）网址直达**三大核心能力。支持原生 ES Modules，可直接加载。稿件记录保存在本地，密码和 API 密钥单独加密。[隐私政策](PRIVACY.md)

---

## 核心功能

### 1. 多平台稿件状态追踪
- 稿件按期刊或阶段分组，**状态时间线默认展开**。点击稿件题目可收起或再次展开。
- 在「稿件追踪」或「平台与账号」点击 **一键添加所有期刊**，可补齐内置目录里支持账号追踪的投稿入口。重复添加会保留已有账号。扩展会检查已打开的作者页面，待连接的入口在识别到稿件后才开始定时同步。
- 在「平台与账号」搜索 **NM、NC、NMI**，可找到 Nature Methods、Nature Communications、Nature Machine Intelligence 各自的 Nature MTS 入口。点击该刊的 **设置自动登录**，填写官网使用的 Login Name 和密码，选择 **保存并查稿**。账号和密码在本机加密保存，每份凭据只用于对应期刊。可通过 **管理登录** 更换或删除凭据。
- Nature MTS 查询优先复用已有会话。需要重新登录时，插件在后台标签页登录，查完自动关闭临时标签页。遇到验证码、双重验证或密码重置时，请切换到期刊标签页完成操作。使用 Springer Nature SNAPP 的期刊共用一个入口。
- 插件从 **Author Tasks → Live Manuscripts → View Manuscript** 读取题目、投稿日期和当前阶段，再从 **Check Status** 获取各阶段的开始日期。时间线按官网记录排列，阶段停留天数从当前阶段开始日算起。详情暂时不可用时保留已有记录。
- **审稿进度解析**：自动提取 Elsevier 等平台的邀请 / 接受 / 完成审稿人数进度。
- **后台定时同步与桌面通知** 默认每 24 小时更新一次。可在「设置与 API」改为每 1、4、12 小时或仅手动刷新。重启浏览器会保留同步计划，错过的更新只补查一次。首次同步静默建库，后续状态变更通过桌面通知和扩展角标提示。支持跨平台去重和重投稿件关联。
- **arXiv 和 bioRxiv 预印本**。在「平台与账号 → 预印本追踪」粘贴 bioRxiv 公开链接或 DOI，也可以直接在 bioRxiv 公开论文页点击工具栏图标。带版本的链接会自动追踪最新版本，时间线显示公开版本历史。
- **自己的预印本投稿**。打开 [arXiv 用户中心](https://arxiv.org/user/) 的 Article Submissions 和 Articles You Own（只追踪自己账号的文章），或 [bioRxiv](https://submit.biorxiv.org/) 的 Author Area，登录并打开投稿列表。插件会尝试读取带编号、标题和状态的表格。也可在「平台与账号」选择平台后保存并验证。「一键添加所有期刊」包含两个作者中心。会话失效时需重新登录，如网站仅在页面内提供信息，请保持列表页打开后点击「立即查询」。bioRxiv 私人投稿编号与公开编号不同时请另行添加公开链接。
- **arXiv 投稿状态**。`submit/…` 是投稿编号。`on hold` 表示暂缓公开，arXiv 正在检查本次提交。作者登录后可预览稿件。正式公告后，已公开的文章会显示摘要页与公开 PDF 链接。[查看 arXiv 状态说明](https://info.arxiv.org/help/submit_status.html#on-hold)
- **免登录直连追踪**：
  - **Elsevier**（`track.authorhub.elsevier.com` 确认邮件追踪链接 / UUID）
  - **APS**（Physical Review 系列：稿件号 + 作者姓）
  - **IOP Publishing**（稿件号）
- **账号与会话自动同步**：支持 ScholarOne（IEEE / Wiley / Taylor & Francis / SAGE / BMJ / mc03 / mc04）、IEEE Author Portal (Research Exchange)、IEEE PaperCept、IFAC PaperPlaza、Editorial Manager、Springer Nature SNAPP、MDPI SuSy、Wiley Author Services、AIP PeerX-Press、SIAM、AGU GEMS、TCCT CMS（CCC / CCDC）。
- **任意投稿网站通用识别**：打开 OJS、eJournalPress 或任意表格型投稿系统页面，点击工具栏 Paper Accept 图标即可一键识别并追踪页面稿件；同时支持手动登记任意平台稿件。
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
   git clone https://github.com/mapengsen/Paper-Accept.git
   ```
2. 在 Chrome 打开 `chrome://extensions`（或在 Edge 打开 `edge://extensions`）。
3. 打开右上角 **开发者模式 (Developer mode)**。
4. 点击 **加载已解压的扩展程序 (Load unpacked)**，选择本仓库根目录（包含 `manifest.json` 的目录）。
5. 扩展安装后会自动打开欢迎引导页：
   - 在 **「平台与账号」** 添加你的投稿平台或 Elsevier 追踪链接；
   - 在 **「设置与 API」** 填入你的大模型 API Key 并点击 **测试连接**；
   - 在 **「AI 选刊推荐」** 与 **「投稿指南库」** 体验智能选刊与投稿要求直达。

---

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
