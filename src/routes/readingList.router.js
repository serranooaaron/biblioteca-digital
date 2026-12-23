import { Router } from 'express';
import BookDTO from '../dto/Book.dto.js';
import { requireAuth } from '../middlewares/auth.js';
import { ReadingListError, addToList, isFreeForAll, listOf, removeFromList, setNotify } from '../utils/readingList.js';

// "Para leer después" del lector logueado: cada uno ve y toca solo su lista.
const router = Router();
router.use(requireAuth);

const handle = (run) => async (req, res, next) => {
  try {
    await run(req, res);
  } catch (error) {
    if (error instanceof ReadingListError) return res.status(error.status).send({ status: 'error', error: error.message });
    return next(error);
  }
};

router.get('/', handle(async (req, res) => {
  const items = await listOf(req.user.id);
  res.send({
    status: 'success',
    payload: items.map((item) => ({ book: BookDTO.getPublicFrom(item.book), notify: item.notify, free: isFreeForAll(item.book), savedAt: item.createdAt })),
  });
}));

// Guardar: 201 si es nuevo, 200 si ya estaba.
router.post('/:bid', handle(async (req, res) => {
  const { created } = await addToList({ userId: req.user.id, bookId: req.params.bid });
  res.status(created ? 201 : 200).send({ status: 'success', message: 'Guardado para leer después', payload: { saved: true } });
}));

// Quitar: si no estaba, responde igual.
router.delete('/:bid', handle(async (req, res) => {
  await removeFromList({ userId: req.user.id, bookId: req.params.bid });
  res.send({ status: 'success', message: 'Lo quitamos de tu lista', payload: { saved: false } });
}));

// Aviso de un libro: { notify: true } o { notify: false }.
router.patch('/:bid', handle(async (req, res) => {
  const { notify } = await setNotify({ userId: req.user.id, bookId: req.params.bid, notify: req.body?.notify });
  res.send({
    status: 'success',
    message: notify ? 'Te avisamos cuando se pueda pedir' : 'Listo, no te avisamos de este libro',
    payload: { notify },
  });
}));

export default router;
