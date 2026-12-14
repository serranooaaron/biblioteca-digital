// Roles de la biblioteca y qué puede hacer cada uno.
// - user (Lector): pide, reserva, renueva y devuelve sus libros.
// - ayudante (Ayudante de biblioteca): aprueba o rechaza solicitudes y gestiona los préstamos.
// - admin (Administrador): además, el catálogo, los mensajes y quién es ayudante.
// - dev (Admin dev): además, gestiona los usuarios; es el único que da o quita el rol Administrador.
export const ROLES = {
  user: 'Lector',
  ayudante: 'Ayudante de biblioteca',
  admin: 'Administrador',
  dev: 'Admin dev',
};
export const ROLE_IDS = Object.keys(ROLES);

// Personal de la biblioteca: atiende las solicitudes de préstamo y registra préstamos y devoluciones.
export const STAFF_ROLES = ['ayudante', 'admin', 'dev'];
// Administran el catálogo, los mensajes y el panel completo.
export const ADMIN_ROLES = ['admin', 'dev'];

export const isStaff = (role) => STAFF_ROLES.includes(role);
export const isAdminRole = (role) => ADMIN_ROLES.includes(role);

// Roles que cada uno puede dar (y quitar): el admin dev, todos; el administrador, solo entre lector
// y ayudante. Nadie más cambia roles.
export const assignableRoles = (actorRole) => {
  if (actorRole === 'dev') return ROLE_IDS;
  if (actorRole === 'admin') return ['user', 'ayudante'];
  return [];
};

// Un cambio de rol vale si el rol actual y el nuevo están entre los que puede dar quien lo hace:
// así un administrador no puede tocar a otro administrador ni al admin dev.
export const canChangeRole = (actorRole, currentRole, nextRole) => {
  const allowed = assignableRoles(actorRole);
  return allowed.includes(currentRole) && allowed.includes(nextRole);
};
