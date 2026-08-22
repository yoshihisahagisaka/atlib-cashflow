// 全ページ共通: /api/*が401を返したらlogin.htmlへリダイレクトする（window.fetchをラップ）。
// 同一オリジンのfetchはcredentials未指定でもCookieが自動送信されるため、各ページの既存fetchJson実装は
// 変更不要。ヘッダーに読み込むだけで効くようにしている。
(function () {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const res = await originalFetch(input, init);
    const url = typeof input === 'string' ? input : input.url;
    if (res.status === 401 && url.startsWith('/api/') && !location.pathname.endsWith('/login.html')) {
      location.href = '/login.html';
    }
    return res;
  };

  const EXEMPT_PATHS = ['/login.html', '/reset-password.html', '/change-password.html'];

  function isExemptPage() {
    if (location.pathname.startsWith('/print/')) return true;
    return EXEMPT_PATHS.some((p) => location.pathname.endsWith(p));
  }

  document.addEventListener('DOMContentLoaded', () => {
    const logoutEl = document.getElementById('nav-logout');
    if (logoutEl) {
      logoutEl.addEventListener('click', async (e) => {
        e.preventDefault();
        await fetch('/api/auth/logout', { method: 'POST' });
        location.href = '/login.html';
      });
    }

    // パスワードポリシー未対応（16文字未満の可能性がある既存アカウント等）のユーザーを
    // change-password.htmlへ誘導する。あくまでクライアント側の誘導であり、サーバー側でAPIを
    // 一律ブロックする強制ロックではない（社内向けツールのため、この程度のnudgeで十分と判断）。
    if (isExemptPage()) return;
    originalFetch('/api/auth/me', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.mustChangePassword) {
          location.href = '/change-password.html';
        }
      })
      .catch(() => {});
  });
})();
