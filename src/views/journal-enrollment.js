import { closeModal, openModal, sendHubMessage, showToast } from './ui-kit.js';

export function addJournalsButton(isZh) {
  return `<button type="button" class="btn btn-soft" data-add-all-journals>＋ ${isZh ? '一键添加所有期刊' : 'Add all journals'}</button>`;
}

export function bindAddJournals(stage, ctx) {
  const button = stage.querySelector('[data-add-all-journals]');
  const isZh = ctx.i18n.lang.startsWith('zh');
  button?.addEventListener('click', async () => {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = isZh ? '正在添加…' : 'Adding…';
    try {
      const result = await sendHubMessage({ type: 'AP_ADD_ALL_JOURNALS' });
      if (!result?.ok) throw new Error(result?.error || (isZh ? '添加失败' : 'Could not add journals'));
      await ctx.reload();
      const { total, added, connected } = result;
      const pending = ctx.state.accounts.filter((a) => a.catalogPending).length;
      openModal({
        title: isZh ? `已收录全部 ${total} 个投稿入口` : `All ${total} submission sites are listed`,
        bodyHtml: `
          <p>${isZh
            ? `本次新增 ${added} 个入口，从已打开的页面连接了 ${connected} 个。还有 ${pending} 个待连接。`
            : `Added ${added} sites and connected ${connected} from open tabs. ${pending} still pending.`}</p>
          <p>${isZh
            ? '在「平台与账号」搜索期刊或简称，打开官网并登录作者中心。识别到稿件后会自动开始追踪。'
            : 'Search by journal or abbreviation in Portals & Accounts. Sign in and open the author dashboard to start tracking detected papers.'}</p>
          <p style="color:var(--text-secondary)">${isZh
            ? 'Elsevier、APS、IOP 的单稿追踪还需提供专属链接或稿件信息。'
            : 'Direct tracking for Elsevier, APS and IOP requires a tracking link or manuscript details.'}</p>
          <div class="actions-row">
            <button type="button" class="btn btn-primary" data-view-sites>${isZh ? '查看期刊与登录入口' : 'View journals and sign in'}</button>
            <button type="button" class="btn" data-view-trackers>${isZh ? '填写单稿信息' : 'Set up a direct tracker'}</button>
          </div>`,
        onMount(body) {
          for (const [action, target] of [['sites', '#journal-search'], ['trackers', '#form-direct-elsevier input']]) {
            body.querySelector('[data-view-' + action + ']').addEventListener('click', () => {
              closeModal();
              ctx.navigate('portals');
              const input = stage.querySelector(target);
              input?.scrollIntoView({ block: 'center' });
              input?.focus();
            });
          }
        },
      });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
}
