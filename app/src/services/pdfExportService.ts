import puppeteer from 'puppeteer';

/**
 * 指定URL（自サーバーの印刷用HTMLページ）をヘッドレスChromeで開いてPDF化する。
 * msp-customer-portal/batch/generate-monthly-reports.ts と同じpuppeteerパターン。
 *
 * この内部リクエストはループバック（127.0.0.1）から発行されるため、requireAuthOrLocalhost
 * のループバック例外により、セッションCookie無しでも通過できる（page.authenticate等は不要）。
 *
 * PUPPETEER_EXECUTABLE_PATH が設定されている場合（Alpineコンテナ内でapkのchromiumを使う場合）は
 * それを使う。未設定時はpuppeteerが管理するバンドル版Chromeを使う（ローカル開発）。
 */
export async function renderPageToPdf(url: string): Promise<Buffer> {
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    // Cloud Runのコンテナはrootで実行されるため、Chromiumのsandboxがそのままでは起動できない
    // （"Running as root without --no-sandbox is not supported"で起動失敗する）。自サーバーの
    // 印刷用HTMLしか開かない内部利用のため、無効化しても実害はない。
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'networkidle0' });
    // 印刷用ページはfetch()完了後にDOMを組み立てるため、念のため完了フラグも待つ
    await page.waitForFunction('window.__renderComplete === true', { timeout: 10_000 }).catch(() => {});
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' },
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
