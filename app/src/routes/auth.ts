import { Router } from 'express';
import { z } from 'zod';
import { MIN_PASSWORD_LENGTH, type AuthService } from '../services/authService';
import type { UsersRepo } from '../services/usersRepo';
import { requireAuth, setSessionCookie, clearSessionCookie } from '../middleware/auth';
import { checkLoginRateLimit, loginRateLimiter } from '../middleware/rateLimit';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const resetRequestSchema = z.object({
  email: z.string().email(),
});

const resetConfirmSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH),
});

const bootstrapSchema = z.object({
  email: z.string().email(),
  password: z.string().min(MIN_PASSWORD_LENGTH),
  name: z.string().max(100).nullable().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH),
});

/**
 * 未認証で呼べるルート（login/logout/password-reset/bootstrap）。server.tsではrequireAuthの
 * 手前（adminGate外）でマウントすること。
 */
export function createAuthRouter(authService: AuthService, usersRepo: UsersRepo, isProduction: boolean): Router {
  const router = Router();

  router.post('/login', checkLoginRateLimit, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request' });
      return;
    }
    const { email, password } = parsed.data;

    const token = await authService.login(email, password);
    if (!token) {
      loginRateLimiter.recordFailure(email.toLowerCase());
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    loginRateLimiter.recordSuccess(email.toLowerCase());
    setSessionCookie(res, token, isProduction);
    res.status(204).end();
  });

  router.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.post('/password-reset/request', async (req, res) => {
    const parsed = resetRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request' });
      return;
    }
    // アカウントの存在有無を漏らさないため、成否によらず常に同じレスポンスを返す。
    // メール送信失敗（SMTP障害等）はレスポンスに影響させず、サーバーログにのみ残す
    // （Express4のasyncハンドラは例外を自動捕捉せず、投げっぱなしにするとプロセス全体が
    // 未処理rejectionで落ちうるため、ここで確実に捕まえる）。
    try {
      await authService.requestPasswordReset(parsed.data.email);
    } catch (err) {
      console.error('Password reset email failed:', err);
    }
    res.status(204).end();
  });

  router.post('/password-reset/confirm', async (req, res) => {
    const parsed = resetConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request' });
      return;
    }
    const ok = await authService.confirmPasswordReset(parsed.data.token, parsed.data.newPassword);
    if (!ok) {
      res.status(400).json({ error: 'Invalid or expired token' });
      return;
    }
    res.status(204).end();
  });

  // usersが0件のときだけ有効（本番DBにSSH等で直接アクセスできないため、最初の1人だけこの経路で作る）。
  router.get('/bootstrap-status', (_req, res) => {
    res.json({ needsSetup: usersRepo.count() === 0 });
  });

  router.post('/bootstrap', async (req, res) => {
    if (usersRepo.count() > 0) {
      res.status(403).json({ error: '初期セットアップは既に完了しています' });
      return;
    }
    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    const { email, password, name } = parsed.data;
    const passwordHash = await authService.hashPassword(password);
    const id = usersRepo.create({ email, passwordHash, name: name ?? null, mustChangePassword: false });

    const token = await authService.login(email, password);
    if (token) setSessionCookie(res, token, isProduction);
    res.status(201).json({ id });
  });

  router.post('/change-password', requireAuth(authService), async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    const { currentPassword, newPassword } = parsed.data;
    const ok = await authService.changePassword(req.userId!, currentPassword, newPassword);
    if (!ok) {
      res.status(400).json({ error: '現在のパスワードが正しくありません' });
      return;
    }
    res.status(204).end();
  });

  router.get('/me', requireAuth(authService), (req, res) => {
    const user = usersRepo.findById(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ email: user.email, name: user.name, mustChangePassword: user.mustChangePassword });
  });

  return router;
}
