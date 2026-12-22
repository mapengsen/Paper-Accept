# Paper Accept

[简体中文](README.md) · **English**

**Paper Accept** is a zero-build Manifest V3 browser extension for Chrome and Edge that combines **multi-platform manuscript peer-review status tracking**, **AI-powered journal & conference recommendation (bring your own LLM API)**, and a **direct Author Guidelines & submission portal finder**. [Privacy policy](PRIVACY.md)

## Preprints

- On arXiv, `submit/…` identifies a submission. An [on hold](https://info.arxiv.org/help/submit_status.html#on-hold) submission is awaiting checks. The author can preview the PDF after signing in. Announced articles link to their public abstract and PDF.

- In Portals & Accounts, paste a public bioRxiv URL or DOI. You can also use the toolbar on the bioRxiv paper page. A versioned link tracks the newest version and displays the public version history.
- For your own submissions, sign in to [arXiv](https://arxiv.org/user/) and open Article Submissions or Articles You Own. Only your own arXiv articles are tracked. For bioRxiv, visit the [bioRxiv Author Area](https://submit.biorxiv.org/). The extension looks for submission tables with IDs, titles and statuses. Both portals are included in Add all journals. If needed, leave the list open and check again. Sign in again when the session expires. On bioRxiv, add the public link separately if the public ID differs from the submission ID.

---

## Key Features

### 1. Multi-Platform Manuscript Status Tracking
- Group papers by journal or stage. **Timelines open by default**. Select a manuscript title to collapse or expand its history.
- Choose **Add all journals** on the dashboard or in Portals & Accounts to add missing account sites from the built-in directory. Existing accounts are preserved. The extension checks open author pages and starts scheduled sync for pending sites once it detects papers.
- Search for **NM, NC or NMI** in Portals & Accounts to find the separate Nature MTS sites for Nature Methods, Nature Communications and Nature Machine Intelligence. Choose **Set up auto sign-in**, enter the journal's Login Name and password, and select **Save and check**. Each login is encrypted locally and bound to that journal. Use **Manage login** to replace or remove it.
- Nature MTS checks reuse your browser session first. If needed, a temporary background tab signs in and closes automatically after the check. Switch to the journal tab for challenges, two-factor verification or password resets. Journals on Springer Nature SNAPP share a single entry.
- The extension reads the title, submission date and current stage from **Author Tasks → Live Manuscripts → View Manuscript**. It uses the **Check Status** timeline to calculate days in the current stage. Existing records are preserved when details are temporarily unavailable.
- **Reviewer Counter Parsing**: Extracts reviewer invitation, acceptance, and completion counts where available (such as Elsevier Track Your Submission).
- **Background sync** runs every 24 hours by default. Settings also offers 1, 4 or 12 hours and manual refresh only. Browser restarts preserve the schedule and missed checks run once. The first sync is silent. Later changes update the badge and trigger desktop notifications. Tracking supports cross-portal deduplication and links resubmissions to earlier records.
- **No-Login Direct Trackers**: Elsevier Track Your Submission (UUID link), APS Physical Review (accession code + last name), and IOP Publishing.
- **Publisher Account & Session Portals**: ScholarOne (IEEE, Wiley, Taylor & Francis, SAGE, BMJ, mc03/mc04), IEEE Author Portal (Research Exchange), IEEE PaperCept, IFAC PaperPlaza, Editorial Manager, Springer Nature SNAPP, MDPI SuSy, Wiley Author Services, AIP PeerX-Press, SIAM, AGU GEMS, and TCCT CMS.
- **Universal Page Detector & Manual Entries**: Click the toolbar icon on any table-based submission dashboard (OJS, eJournalPress, custom portals) to capture and watch manuscripts automatically, or log any paper manually.
- **Exports**: Export all tracked manuscripts and timelines to **Markdown** or **CSV**.

### 2. AI Venue Recommender (Bring Your Own LLM API)
- **Multi-Provider LLM Gateway**: Built-in presets for **OpenAI, DeepSeek, Anthropic Claude, Google Gemini, SiliconFlow, Alibaba Qwen (DashScope), Moonshot Kimi, Zhipu GLM, OpenRouter**, plus any **OpenAI-compatible / local Ollama** endpoint, with multi-profile switching and live connection testing.
- **Tailored Venue Matching**: Input title, abstract, keywords, discipline, venue type (journal/conference/both), tier preference, OA preference, and custom constraints—or prefill directly from a tracked manuscript.
- **Tiered Recommendations**: Returns ranked **Reach / Best Fit / Safe Choice** venues with match scores, fit rationale, reviewer risk analysis, and actionable submission advice.
- **Live Metadata Verification**: Automatically verifies recommended venues against the built-in curated directory plus live **OpenAlex** and **Crossref** APIs (canonical title, ISSN, 2-year citation impact, OA/APC) to guard against hallucinated journals or dead links.

### 3. Direct Submission Guidelines Finder & AI Rule Extractor
- **3-Layer Official URL Resolution**:
  1. Built-in verified directory of 50+ major journals and conferences across CS/AI, Robotics & Control, EE/Engineering, Medicine & Bio, Materials/Chem/Energy, Physics/Math, and Multidisciplinary fields;
  2. Live search across 200k+ journals via **OpenAlex** and **Crossref**, paired with publisher-specific official Author Guidelines URL synthesis (Elsevier ScienceDirect, Springer Link, Nature, MDPI, Wiley, PLOS, Frontiers, Taylor & Francis, ACM, Oxford, SAGE, Cambridge, ACS, APS, AIP, IEEE);
  3. Smart publisher-scoped search fallback so you always reach the official guidelines page.
- **AI Submission Checklist Extractor**: Fetches the official Guide for Authors page and extracts page/word limits, LaTeX/Word templates, blind review model, required materials, figure/reference rules, APC policy, and desk-reject pitfalls.
- **Target Venue Wishlist**: Bookmark promising journals and conferences with one-click access to their guidelines and submission portals.

### 4. Security, Privacy & Encrypted Backups
- **Local WebCrypto AES-GCM Vault**: Publisher credentials and LLM API keys are encrypted locally using a non-extractable AES-GCM-256 master key stored only in IndexedDB.
- **Strict Credential Origin Allowlist**: Publisher credentials are only ever sent to allowlisted authentication origins for that publisher; auto-retry pauses immediately if a portal rejects credentials.
- **Read-Only Access**: Reads status views only—never submits, modifies, or withdraws manuscripts.
- **Encrypted Archive Export/Restore**: Export or restore all local data (including encrypted secrets) using a passphrase-protected PBKDF2-SHA256 + AES-GCM-256 backup file, or wipe all local data in one click.

---

## Installation (Chrome / Edge)

1. Clone this repository:
   ```bash
   git clone https://github.com/mapengsen/Paper-Accept.git
   ```
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the repository root folder containing `manifest.json`.

---

## License

Released under the [MIT License](LICENSE).
