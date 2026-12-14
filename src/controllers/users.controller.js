import { booksService, reservationsService, usersService } from "../services/index.js"
import { assignHold } from "../utils/reservations.js";
import UserDTO from "../dto/User.dto.js";
import { ROLES, ROLE_IDS, canChangeRole } from "../utils/roles.js";
import { cancelRequestsOf } from "../utils/loanRequests.js";

const UPDATABLE_FIELDS = ["first_name", "last_name", "role"];

/**
 * @function getAllUsers
 * @description Obtiene todos los usuarios disponibles en la base de datos (sin contraseñas).
 * @route GET /api/users/
 * @returns {Object} Retorna un objeto con el estado de la operación y la lista de usuarios.
 */
const getAllUsers = async (req, res) => {
    const users = await usersService.getAll();
    res.send({ status: "success", payload: users.map(UserDTO.getPublicFrom) })
}

const getUser = async (req, res) => {
    const userId = req.params.uid;
    const user = await usersService.getUserById(userId);
    if (!user) return res.status(404).send({ status: "error", error: "User not found" })
    res.send({ status: "success", payload: UserDTO.getPublicFrom(user) })
}

// Solo se pueden cambiar nombre, apellido y rol: la contraseña o el email no se tocan por esta vía.
// El nombre lo cambia el admin dev. El rol, según quién lo cambie (ver src/utils/roles.js): el
// admin dev da cualquiera; el administrador solo pasa cuentas entre lector y ayudante.
const updateUser = async (req, res) => {
    const userId = req.params.uid;
    const user = await usersService.getUserById(userId);
    if (!user) return res.status(404).send({ status: "error", error: "User not found" })

    const updateBody = Object.fromEntries(
        Object.entries(req.body).filter(([key]) => UPDATABLE_FIELDS.includes(key))
    );
    if (Object.values(updateBody).some((value) => typeof value !== "string")) {
        return res.status(400).send({ status: "error", error: "Los datos tienen que ser texto" });
    }
    if ((updateBody.first_name !== undefined || updateBody.last_name !== undefined) && req.user.role !== "dev") {
        return res.status(403).send({ status: "error", error: "Solo el admin dev cambia los datos de una cuenta" });
    }
    if (updateBody.role !== undefined) {
        if (!ROLE_IDS.includes(updateBody.role)) {
            return res.status(400).send({ status: "error", error: "Rol inválido" });
        }
        if (userId === req.user.id) {
            return res.status(400).send({ status: "error", error: "No puedes cambiar tu propio rol" });
        }
        if (!canChangeRole(req.user.role, user.role, updateBody.role)) {
            return res.status(403).send({
                status: "error",
                error: req.user.role === "dev"
                    ? "No tienes permiso para este cambio de rol"
                    : `Solo el admin dev puede dar o quitar el rol ${ROLES[user.role === "user" || user.role === "ayudante" ? updateBody.role : user.role]}`,
            });
        }
    }
    await usersService.update(userId, updateBody);
    res.send({ status: "success", message: "User updated" })
}

const deleteUser = async (req, res) => {
    const userId = req.params.uid;
    if (userId === req.user.id) {
        return res.status(400).send({ status: "error", error: "No puedes borrar tu propia cuenta desde aquí" });
    }
    const user = await usersService.getUserById(userId);
    if (!user) return res.status(404).send({ status: "error", error: "User not found" })
    // Si se borrara con libros en su poder, esos libros quedarían prestados para siempre.
    if (user.books.length > 0) {
        return res.status(409).send({ status: "error", error: "El usuario tiene libros prestados: registra la devolución antes de borrarlo" });
    }
    await cancelRequestsOf(userId);
    await usersService.delete(userId);
    // Sus lugares en listas de espera se liberan; un libro apartado para él pasa al siguiente lector.
    await reservationsService.deleteMany({ user: userId });
    const held = await booksService.getAll({ heldFor: userId }).select("_id").lean();
    for (const book of held) await assignHold(book._id);
    res.send({ status: "success", message: "User deleted" })
}

export default {
    deleteUser,
    getAllUsers,
    getUser,
    updateUser
}
