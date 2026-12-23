import { Router } from 'express';
import loansController from '../controllers/loans.controller.js';
import { requireAuth, requireStaff } from '../middlewares/auth.js';
import asyncHandler from '../utils/asyncHandler.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireStaff, asyncHandler(loansController.getAllLoans));
router.get('/mine', asyncHandler(loansController.getMyLoans));
router.get('/:lid', asyncHandler(loansController.getLoan));
router.post('/:uid/:bid', requireStaff, asyncHandler(loansController.createLoan));
router.put('/:lid/return', asyncHandler(loansController.returnLoan));
router.put('/:lid/renew', asyncHandler(loansController.renewLoan));
// El personal levanta el bloqueo por atraso de un lector.
router.delete('/blocks/:uid', requireStaff, asyncHandler(loansController.liftReaderBlock));

export default router;
