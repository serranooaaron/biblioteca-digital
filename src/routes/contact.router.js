import { Router } from 'express';
import contactController from '../controllers/contact.controller.js';
import { requireAdmin } from '../middlewares/auth.js';
import asyncHandler from '../utils/asyncHandler.js';

const router = Router();

router.post('/', asyncHandler(contactController.send));
router.patch('/:id', requireAdmin, asyncHandler(contactController.setStatus));

export default router;
