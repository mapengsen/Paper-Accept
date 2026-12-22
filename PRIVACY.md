# Paper Accept 隐私政策 · Privacy policy

适用于 Paper Accept 1.1.x。English below.

## 本地数据和用途

Paper Accept 帮助作者管理论文投稿和预印本。扩展在支持的投稿网站读取页面中的稿件信息，也可以在你点击工具栏图标时检查当前页。自定义网站需要你另行授权才能定期读取。扩展会保存稿件标题、编号、期刊、作者、摘要（如有）、日期、状态、版本、备注、已关联的网址和追踪标识，以及账号名、偏好、同步日志、选刊历史和收藏。这些记录保存在当前浏览器的扩展存储中。状态变更可以显示在桌面通知中，你可以关闭通知或定时同步。

在「平台与账号」主动设置自动登录时，扩展会在本机加密保存登录凭据。启用 AI 时，API 密钥也会在本机加密。密钥材料由浏览器通过 WebCrypto 和 IndexedDB 管理。普通稿件记录、账号名及日志未单独加密。扩展不会在普通网页登录时收集表单密码。

## 网络访问

- 查询稿件时，浏览器会连接相应投稿系统或你授权的站点，使用现有登录会话、稿件编号、追踪链接或平台要求的作者信息。启用自动登录后，凭据仅用于对应平台登录。arXiv 只从已登录的用户中心读取自己的文章。查询 bioRxiv 公开版本时会向其 API 发送论文编号。扩展不提交、修改或撤回稿件。
- 使用期刊查询或核验时，可能向 OpenAlex、Crossref 或期刊网站发送期刊名称、ISSN 或查询词。调用 AI 功能时，输入的标题、摘要、偏好或指南文本及必要的认证信息会发往你配置的模型服务。请仅发送有权分享的内容，并查看该服务的隐私政策。跟踪稿件不需要 AI。
- 访问这些服务会产生常规网络请求，对方可以接收 IP 地址等连接信息。Paper Accept 没有开发者运营的稿件存储、广告或分析服务器，不出售数据，不用于广告、信用评估或训练通用模型。数据的使用和传输仅限于提供用户选择的投稿管理功能，遵循 Chrome 应用商店的有限使用要求。

## 保留、删除与联系

本地记录会保留到你删除、清除数据或卸载扩展。可移除入口、追踪链接、稿件和模型配置，或在「设置与 API」中清空本机数据。停止追踪后已记录的稿件可单独删除。加密备份可包含密码和 API 密钥。Markdown 和 CSV 为明文。请保管并自行删除导出文件。第三方服务根据其自身政策保留信息。

如有隐私问题，请通过 [GitHub Issues](https://github.com/mapengsen/Paper-Accept/issues) 联系维护者。请勿公开密码、密钥、私人链接或未发表的稿件内容。

## English

Paper Accept 1.1.x helps authors manage manuscripts and preprints. It reads manuscript information on supported submission pages and checks the current page when you open the toolbar popup. Regular checks of a custom site require permission for that site.

**Local records.** The extension stores titles, identifiers, venues, authors, available abstracts, dates, status and version history, notes, connected URLs and tracking tokens, usernames, preferences, sync logs, venue queries, recommendations and bookmarks in the current browser profile. Desktop notifications may display manuscript details. You can disable notifications and scheduled checks. Passwords you enter for automatic login and model API keys are encrypted locally using WebCrypto with key material managed in IndexedDB. Ordinary records, usernames and logs are not separately encrypted. Paper Accept does not collect password submissions from normal website sign-ins.

**Network requests.** The browser contacts the submission services or sites you authorize using browser sessions, manuscript identifiers, tracking links and any required author details. Optional automatic login uses saved credentials only for the corresponding platform. arXiv tracking is limited to your own articles on the signed-in user dashboard. Public bioRxiv version checks send article identifiers to bioRxiv. The extension does not submit, modify or withdraw papers.

Venue lookup and verification may send venue names, ISSNs or search terms to OpenAlex, Crossref or journal sites. Optional AI requests send the supplied title, abstract, preferences or guideline text and required authentication to the model endpoint you configure. Only share material you are authorized to send. Review the provider's privacy policy. Tracking works without AI.

Each service may receive normal connection information such as your IP address. Paper Accept has no developer-operated manuscript server, advertising or analytics service. Data is not sold or used for advertising, credit decisions or training general-purpose models. Use and transfer of user data are limited to the requested submission management features and comply with the Chrome Web Store Limited Use requirements.

**Retention and controls.** Records remain in the browser until removed, cleared or uninstalled. Remove trackers, accounts, papers and AI profiles individually or clear local data in Settings & API. Removing a tracker leaves its historical records available for separate deletion. Encrypted backups can include passwords and API keys. Markdown and CSV exports are plain text. Protect and delete exported files separately. Third-party retention is governed by each service's own policy.

**Contact.** Use [GitHub Issues](https://github.com/mapengsen/Paper-Accept/issues) for privacy questions. Keep credentials, private URLs and unpublished manuscripts out of public issues.
