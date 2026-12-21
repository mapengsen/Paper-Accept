# Accept paper

[简体中文](README.md) · **English**

**Accept paper** is a zero-build Manifest V3 browser extension for Chrome and Edge that combines **multi-platform manuscript peer-review status tracking**, **AI-powered journal & conference recommendation (bring your own LLM API)**, and a **direct Author Guidelines & submission portal finder**.

---

## Key Features

### 1. Multi-Platform Manuscript Status Tracking
- **Unified Dashboard & Status Timelines**: Normalizes heterogeneous publisher statuses into canonical editorial stages (*Submitted, With Editor, Under Review, Decision Pending, Revision Needed, Accepted, Rejected, Withdrawn*), grouped by journal or stage, with expandable per-paper status timelines and elapsed-day counters.
- **Reviewer Counter Parsing**: Extracts reviewer invitation, acceptance, and completion counts where available (such as Elsevier Track Your Submission).
- **Scheduled Background Sync & Notifications**: Configurable polling intervals (1h / 4h / 12h / 24h / manual), desktop notifications and badge counts on status changes, silent initial sync, 30-day recency alerts, cross-portal deduplication (e.g. ScholarOne + IEEE Author Portal), and automatic Reject & Resubmit linking.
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
   git clone https://github.com/mapengsen/Accept-paper.git
   ```
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the repository root folder containing `manifest.json`.

---

## Development & Testing

Requires Node.js 20+ (zero `npm install` dependencies required):

```bash
npm test       # Run native node:test unit tests
npm run icons  # Regenerate brand PNG icons
npm run pack   # Build dist/accept-paper-v1.0.0.zip
```

## License

Released under the [MIT License](LICENSE).
