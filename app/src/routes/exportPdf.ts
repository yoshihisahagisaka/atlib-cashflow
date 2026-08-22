import { Router } from 'express';
import { renderPageToPdf } from '../services/pdfExportService';

/** requireAuthOrLocalhostの配下でマウントされる前提（server.ts側で適用）。 */
export function createExportPdfRouter(baseUrl: string): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const view = req.query.view === 'monthly' ? 'monthly' : 'dashboard';
    const page = view === 'monthly' ? 'monthly-print.html' : 'dashboard-print.html';

    try {
      const pdf = await renderPageToPdf(`${baseUrl}/print/${page}`);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="cashflow_${view}.pdf"`);
      res.send(pdf);
    } catch (err) {
      console.error('PDF export failed:', err);
      res.status(500).json({ error: 'PDF生成に失敗しました' });
    }
  });

  return router;
}
