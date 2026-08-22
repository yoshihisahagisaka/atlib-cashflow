import * as crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { AuthService } from '../services/authService';
import type { UsersRepo } from '../services/usersRepo';
import type { Mailer } from '../services/mailer';

const inviteSchema = z.object({
  email: z.string().email(),
  name: z.string().max(100).nullable().optional(),
});

/** requireAuthの配下でマウントされる前提（server.ts側で適用）。gcloud iap web add/remove-iam-policy-bindingの代替。 */
export function createAdminUsersRouter(
  authService: AuthService,
  usersRepo: UsersRepo,
  mailer: Mailer,
  loginUrl: string,
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ users: usersRepo.list().map((u) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt })) });
  });

  router.post('/', async (req, res) => {
    const parsed = inviteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
      return;
    }
    const { email, name } = parsed.data;
    if (usersRepo.findByEmail(email)) {
      res.status(409).json({ error: 'このメールアドレスは既に登録されています' });
      return;
    }

    const temporaryPassword = crypto.randomBytes(16).toString('base64url'); // 22文字程度のランダムな仮パスワード（16文字ポリシーに余裕を持たせる）
    const passwordHash = await authService.hashPassword(temporaryPassword);
    const id = usersRepo.create({ email, passwordHash, name: name ?? null, mustChangePassword: true });

    // アカウント自体は既に作成済みのため、メール送信失敗（SMTP障害等）で全体を失敗にはしない
    // （Express4のasyncハンドラは例外を自動捕捉せず、投げっぱなしにするとプロセス全体が
    // 未処理rejectionで落ちうるため、ここで確実に捕まえる）。招待メールが届いたかどうかは
    // emailSentで呼び出し側に伝え、失敗時は管理者が仮パスワードを別途伝える必要がある旨を表示する。
    let emailSent = true;
    try {
      await mailer.sendWelcomeEmail(email, temporaryPassword, loginUrl);
    } catch (err) {
      emailSent = false;
      console.error('Welcome email failed:', err);
    }
    res.status(201).json({ id, emailSent });
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    if (id === req.userId) {
      res.status(400).json({ error: '自分自身は削除できません' });
      return;
    }
    const deleted = usersRepo.delete(id);
    if (!deleted) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(204).end();
  });

  return router;
}
