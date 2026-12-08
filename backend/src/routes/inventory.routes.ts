import { Router, type Router as RouterType } from 'express';
import {
  listItems,
  getItemById,
  createItem,
  updateItem,
  deleteItem,
  releaseQuarantine,
  uploadImage
} from '../controllers/inventory.controller';
import { requireAuth, requirePermission } from '../middlewares/auth';
import multer from 'multer';
import { AppError } from '../middlewares/errorHandler';
import { itemImageExtensions } from '../services/storage.service';

const router: RouterType = Router();

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (itemImageExtensions.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new AppError('Tipo de arquivo não permitido. Use JPEG, PNG, WebP ou GIF.', 415));
    }
  },
});

router.get('/', listItems);
router.get('/management', requireAuth, requirePermission('manipular_estoque'), listItems);
router.get('/:id', getItemById);

router.use(requireAuth);
router.post('/', requirePermission('manipular_estoque'), createItem);
router.put('/:id', requirePermission('manipular_estoque'), updateItem);
router.delete('/:id', requirePermission('manipular_estoque'), deleteItem);
router.post('/:id/quarantine/release', requirePermission('manipular_estoque'), releaseQuarantine);
router.post(
  '/:id/image',
  requirePermission('manipular_estoque'),
  (req, res, next) => upload.single('image')(req, res, error => {
    if (error instanceof multer.MulterError) {
      next(error.code === 'LIMIT_FILE_SIZE'
        ? new AppError('A imagem deve ter no máximo 5 MB.', 413)
        : new AppError('Envie apenas um arquivo no campo de imagem.', 400));
      return;
    }
    next(error);
  }),
  uploadImage
);

export default router;
