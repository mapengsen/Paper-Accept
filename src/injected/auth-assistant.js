/**
 * Paper Accept — Login assistant content script.
 * Automated session renewal: fills username/password ONLY inside an extension-initiated
 *    minimized auth window and flags CAPTCHA/2FA challenges for human completion.
 */

(() => {
  if (globalThis.__apAuthAssistantLoaded) return;
  globalThis.__apAuthAssistantLoaded = true;

  function findLoginControls(root = document) {
    const passInput = root.querySelector('input[type="password"]:not([disabled])');
    if (!passInput) return null;

    const form = passInput.closest('form') || root;
    const userCandidates = Array.from(
      form.querySelectorAll(
        'input[type="email"], input[type="text"], input[name*="user" i], input[name*="login" i], input[name*="pin" i], input[id*="user" i], input[id*="email" i]'
      )
    ).filter((el) => el !== passInput && el.offsetParent !== null);

    const userInput = userCandidates[0] || null;
    const submitBtn = form.querySelector(
      'button[type="submit"], input[type="submit"], button[name*="login" i], button[id*="login" i]'
    );
    return { form, userInput, passInput, submitBtn };
  }

  function hasChallengeWidget() {
    return Boolean(
      document.querySelector(
        'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, #cf-turnstile'
      )
    ) || /two-factor|verification code|enter the code|captcha/i.test(document.body?.innerText || '');
  }

  function hasCredentialErrorText() {
    const text = (document.body?.innerText || '').slice(0, 6000);
    return /invalid (?:user|email|pin|password|credentials)|incorrect (?:password|login)|authentication failed/i.test(text);
  }

  function setNativeValue(input, value) {
    const proto = Object.getPrototypeOf(input);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc?.set) {
      desc.set.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Active autofill requested by background minimized-window session runner
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'AP_AUTOFILL_LOGIN') return false;

    if (hasChallengeWidget()) {
      sendResponse({ ok: false, challengeDetected: true });
      return true;
    }

    if (hasCredentialErrorText()) {
      sendResponse({ ok: false, credentialRejected: true });
      return true;
    }

    const controls = findLoginControls(document);
    if (!controls?.userInput || !controls?.passInput) {
      sendResponse({ ok: false, formMissing: true });
      return true;
    }

    setNativeValue(controls.userInput, message.username);
    setNativeValue(controls.passInput, message.password);

    setTimeout(() => {
      if (controls.submitBtn) {
        controls.submitBtn.click();
      } else if (controls.form instanceof HTMLFormElement) {
        controls.form.submit();
      }
    }, 250);

    sendResponse({ ok: true, submitted: true });
    return true;
  });
})();
