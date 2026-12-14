import userModel from '../dao/models/User.js';
import { COOKIE_NAME, verifyToken } from '../utils/auth.js';
import { isEmailVerified } from '../utils/emailVerification.js';
import { ADMIN_ROLES, ROLES, STAFF_ROLES, isAdminRole, isStaff } from '../utils/roles.js';

// Lee la cookie en cada request y deja el usuario disponible para rutas y vistas.
// Además de la firma, compara la versión de sesión del token con la del usuario: si la
// contraseña cambió (o la cuenta ya no existe), el token deja de valer aunque no haya vencido.
// Nombre y rol salen de la base, así un cambio se ve al instante en todas las sesiones.
export const attachUser = async (req, res, next) => {
  const token = req.cookies?.[COOKIE_NAME];
  if (token) {
    try {
      const payload = verifyToken(token);
      const user = await userModel.findById(payload.id).select('first_name last_name email role sessionVersion emailVerified').lean();
      if (!user || (user.sessionVersion ?? 0) !== (payload.sv ?? 0)) throw new Error('Sesión cerrada');
      req.user = {
        id: user._id.toString(),
        name: `${user.first_name} ${user.last_name}`,
        first_name: user.first_name,
        last_name: user.last_name,
        email: user.email,
        role: user.role,
        emailVerified: isEmailVerified(user),
      };
    } catch {
      req.user = undefined;
      res.clearCookie(COOKIE_NAME);
    }
  }
  res.locals.user = req.user || null;
  // Lo que ve cada rol en el menú y en el panel.
  res.locals.isAdmin = isAdminRole(req.user?.role);
  res.locals.isStaff = isStaff(req.user?.role);
  res.locals.isDev = req.user?.role === 'dev';
  res.locals.roleLabel = req.user ? ROLES[req.user.role] : null;
  // Aviso "confirma tu email" en todas las páginas mientras falte.
  res.locals.needsVerification = Boolean(req.user && !req.user.emailVerified);
  next();
};

const isApi = (req) => req.originalUrl.startsWith('/api/');

export const requireAuth = (req, res, next) => {
  if (req.user) return next();
  if (!isApi(req)) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  return res.status(401).send({ status: 'error', error: 'Debes iniciar sesión' });
};

// Deja pasar solo a los roles indicados. Sin sesión pide ingresar; con otro rol responde 403.
export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return requireAuth(req, res, next);
  if (roles.includes(req.user.role)) return next();
  if (!isApi(req)) return res.status(403).render('error', { code: 403, message: 'No tienes permiso para ver esta página' });
  return res.status(403).send({ status: 'error', error: 'No tienes permiso para esta acción' });
};

// Catálogo, mensajes y panel completo: administrador y admin dev.
export const requireAdmin = requireRole(...ADMIN_ROLES);
// Solicitudes y préstamos: también el ayudante de biblioteca.
export const requireStaff = requireRole(...STAFF_ROLES);
// Gestión de usuarios (borrar cuentas, dar el rol Administrador): solo el admin dev.
export const requireDev = requireRole('dev');

// Pedir y reservar libros necesitan el email confirmado (las cuentas anteriores a la
// verificación cuentan como confirmadas). Va después de requireAuth.
export const requireVerifiedEmail = (req, res, next) => {
  if (req.user?.emailVerified) return next();
  return res.status(403).send({
    status: 'error',
    code: 'EMAIL_NOT_VERIFIED',
    error: `Confirma tu email para pedir y reservar libros: te enviamos un link a ${req.user?.email}.`,
  });
};
