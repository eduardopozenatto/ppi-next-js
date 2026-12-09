import { Router, type Router as RouterType } from 'express';
import { requireAuth, requirePermission } from '../middlewares/auth';
import {
  getUsers,
  getDirectoryTagOptions,
  searchUsers,
  getUserById,
  updateUser,
  updateUserTag,
  createUser,
  confirmUserInstitutionalLink,
  deleteUser,
  updateUserPermissionOverride,
} from '../controllers/users.controller';

const router: RouterType = Router();

router.use(requireAuth);
const manageUsers = requirePermission('gerenciar_usuarios');
const manageAccess = requirePermission('gerenciar_acessos');
const readDirectory = requirePermission('gerenciar_usuarios', 'gerenciar_acessos');

router.get('/', manageUsers, getUsers);
router.post('/', manageUsers, createUser);
router.post('/search', readDirectory, searchUsers);
router.get('/tag-options', readDirectory, getDirectoryTagOptions);
router.get('/:id', manageUsers, getUserById);
router.put('/:id', manageUsers, updateUser);
router.delete('/:id', manageUsers, deleteUser);
router.post('/:id/institutional-link', manageUsers, manageAccess, confirmUserInstitutionalLink);
router.put('/:id/tag', manageAccess, updateUserTag);
router.put('/:id/permissions/:tagId', manageAccess, updateUserPermissionOverride);

export default router;
