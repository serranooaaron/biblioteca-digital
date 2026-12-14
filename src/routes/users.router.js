import { Router } from 'express';
import usersController from '../controllers/users.controller.js';
import { requireAdmin, requireDev } from '../middlewares/auth.js';
import asyncHandler from '../utils/asyncHandler.js';

const router = Router();

// Administrador y admin dev ven las cuentas y cambian roles (cada uno los que le corresponden,
// ver users.controller). Borrar cuentas es solo del admin dev, el gestor de usuarios.
router.use(requireAdmin);

router.get('/', asyncHandler(usersController.getAllUsers));
router.get('/:uid', asyncHandler(usersController.getUser));
router.put('/:uid', asyncHandler(usersController.updateUser));
router.delete('/:uid', requireDev, asyncHandler(usersController.deleteUser));


export default router;
