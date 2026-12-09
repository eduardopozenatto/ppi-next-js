import { Router, type Router as RouterType } from 'express';
import {
  register,
  login,
  logout,
  getMe,
  uploadAvatarHandler,
  changePassword,
  forgotPassword,
  resetPassword,
  updateProfile,
  requestEmailChange,
  confirmEmailChange,
  requestPhoneChange,
  confirmPhoneChange,
  completeProfile,
} from '../controllers/auth.controller';
import { requireAuth } from '../middlewares/auth';
import multer from 'multer';
import { avatarImageTypes } from '../services/storage.service';
import { AppError } from '../middlewares/errorHandler';

const router: RouterType = Router();

// ─── Avatar upload config ────────────────────────────
const MAX_AVATAR_SIZE = 2 * 1024 * 1024; // 2 MB

const uploadAvatar = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AVATAR_SIZE },
  fileFilter: (_req, file, cb) => {
    if (avatarImageTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new AppError('Tipo de arquivo não permitido. Use JPEG, PNG ou WebP.', 400));
    }
  },
});

// ─── Public routes ───────────────────────────────────
router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);

// ─── Protected routes ────────────────────────────────
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, getMe);
router.patch('/me', requireAuth, updateProfile);
router.post('/avatar', requireAuth, (req, res, next) => {
  uploadAvatar.single('avatar')(req, res, error => {
    if (error instanceof multer.MulterError) {
      next(error.code === 'LIMIT_FILE_SIZE'
        ? new AppError('A foto de perfil deve ter no máximo 2 MB.', 413)
        : new AppError('Envie apenas um arquivo no campo de foto de perfil.', 400));
      return;
    }
    next(error);
  });
}, uploadAvatarHandler);
router.post('/change-password', requireAuth, changePassword);
router.post('/request-email-change', requireAuth, requestEmailChange);
router.post('/confirm-email-change', requireAuth, confirmEmailChange);
router.post('/request-phone-change', requireAuth, requestPhoneChange);
router.post('/confirm-phone-change', requireAuth, confirmPhoneChange);
router.post('/complete-profile', requireAuth, completeProfile);

export default router;
