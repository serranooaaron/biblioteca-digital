import mongoose from 'mongoose';
import BookDTO from '../dto/Book.dto.js';
import loanRequestModel, { REQUEST_STATUSES } from '../dao/models/LoanRequest.js';
import {
  RequestError, approveRequest, cancelRequest, createRequest, expireLoanRequests, rejectRequest,
} from '../utils/loanRequests.js';

const USER_FIELDS = 'first_name last_name email';
const BOOK_FIELDS = 'title author publishedYear cover coverId';

const toPublic = (request) => ({
  ...request,
  book: request.book?.title ? BookDTO.getPublicFrom(request.book) : request.book,
});

// Los errores de la regla responden con su estado y su mensaje; el resto sigue al manejador general.
const handle = (run) => async (req, res, next) => {
  try {
    await run(req, res);
  } catch (error) {
    if (error instanceof RequestError) return res.status(error.status).send({ status: 'error', error: error.message });
    return next(error);
  }
};

// El lector solicita un libro: queda apartado para él hasta que la biblioteca responda.
const create = handle(async (req, res) => {
  const request = await createRequest({ userId: req.user.id, bookId: req.params.bid });
  res.status(201).send({ status: 'success', message: 'Loan requested', payload: { _id: request._id, expiresAt: request.expiresAt } });
});

// Solicitudes del lector logueado, de la más nueva a la más vieja.
const getMine = handle(async (req, res) => {
  await expireLoanRequests();
  const requests = await loanRequestModel.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(50).populate('book', BOOK_FIELDS).lean();
  res.send({ status: 'success', payload: requests.map(toPublic) });
});

// El lector cancela su solicitud pendiente de un libro.
const cancelMine = handle(async (req, res) => {
  await cancelRequest({ userId: req.user.id, bookId: req.params.bid });
  res.send({ status: 'success', message: 'Request cancelled' });
});

// Personal: solicitudes por estado (pendientes por defecto), las más viejas primero.
const getAll = handle(async (req, res) => {
  await expireLoanRequests();
  const status = REQUEST_STATUSES.includes(req.query.status) ? req.query.status : 'pendiente';
  const requests = await loanRequestModel.find({ status }).sort({ createdAt: status === 'pendiente' ? 1 : -1 }).limit(100)
    .populate('user', USER_FIELDS).populate('book', BOOK_FIELDS).lean();
  res.send({ status: 'success', payload: requests.map(toPublic) });
});

const approve = handle(async (req, res) => {
  const { loan } = await approveRequest({ requestId: req.params.rid, staffId: new mongoose.Types.ObjectId(req.user.id) });
  res.send({ status: 'success', message: 'Request approved', payload: { loan: loan._id, dueDate: loan.dueDate } });
});

const reject = handle(async (req, res) => {
  await rejectRequest({ requestId: req.params.rid, staffId: new mongoose.Types.ObjectId(req.user.id), reason: req.body?.reason });
  res.send({ status: 'success', message: 'Request rejected' });
});

export default { approve, cancelMine, create, getAll, getMine, reject };
