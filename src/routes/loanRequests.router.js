import { Router } from 'express';
import loanRequestsController from '../controllers/loanRequests.controller.js';
import { requireAuth, requireStaff, requireVerifiedEmail } from '../middlewares/auth.js';

const router = Router();

router.use(requireAuth);

// Personal de la biblioteca (ayudante, administrador, admin dev).
router.get('/', requireStaff, loanRequestsController.getAll);
router.put('/:rid/approve', requireStaff, loanRequestsController.approve);
router.put('/:rid/reject', requireStaff, loanRequestsController.reject);

// Lectores.
router.get('/mine', loanRequestsController.getMine);
router.post('/:bid', requireVerifiedEmail, loanRequestsController.create);
router.delete('/book/:bid', loanRequestsController.cancelMine);

export default router;
