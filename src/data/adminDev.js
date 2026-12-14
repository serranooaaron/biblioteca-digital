// Paso único al agregar los roles: la cuenta administradora que ya existe pasa a ser el admin dev
// (el gestor de usuarios, único que da el rol Administrador). Lo corre scripts/promover-admin-dev.js.
import userModel from '../dao/models/User.js';

// Sin email elige la única cuenta administradora; si hay más de una, hay que decir cuál.
// No hace nada si ya existe un admin dev. Con apply false solo informa.
export const promoteAdminDev = async ({ email, apply = false } = {}) => {
  const devs = await userModel.find({ role: 'dev' }).select('email').lean();
  if (devs.length) return { result: 'ya existe', email: devs[0].email };

  const admins = await userModel.find({ role: 'admin' }).select('email').lean();
  const wanted = email ? String(email).trim().toLowerCase() : null;
  const target = wanted ? admins.find((admin) => admin.email === wanted) : admins.length === 1 ? admins[0] : null;
  if (!target) {
    return {
      result: wanted ? 'no es administradora' : admins.length ? 'hay varias' : 'sin administradores',
      candidates: admins.map((admin) => admin.email),
    };
  }
  if (!apply) return { result: 'se promovería', email: target.email };

  // Condicional: si alguien cambió el rol en el medio, no se toca.
  const { modifiedCount } = await userModel.updateOne({ _id: target._id, role: 'admin' }, { $set: { role: 'dev' } });
  return { result: modifiedCount ? 'promovida' : 'cambió en el medio', email: target.email };
};
