import { usersService } from "../services/index.js";
import { createHash, passwordValidation } from "../utils/index.js";
import { COOKIE_NAME, cookieOptions, signToken } from "../utils/auth.js";
import { createLoginLimiter, loginLimiter, registerLimiter, waitMessage } from "../utils/loginLimiter.js";
import { passwordProblem } from "../public/js/passwordPolicy.js";
import { RESET_MINUTES, clearResets, consumeReset, findValidReset, sendResetEmail } from "../utils/passwordReset.js";
import { VERIFY_HOURS, confirmEmail, isEmailVerified, markEmailVerified, sendVerificationEmail } from "../utils/emailVerification.js";

// Cambiar la contraseña pide la actual: con una sesión abierta ajena alguien podría probar
// contraseñas, así que tiene su propio límite de intentos (5 por cuenta cada 15 minutos).
export const passwordChangeLimiter = createLoginLimiter();
// "Olvidé mi contraseña": cada pedido cuenta, haya cuenta o no. 3 por email y conexión y
// 10 por conexión cada hora: nadie puede llenar de emails una casilla ni probar direcciones.
export const forgotLimiter = createLoginLimiter({ windowMs: 60 * 60 * 1000, maxPerAccount: 3, maxPerIp: 10 });
// Reenviar el email de confirmación: 3 por cuenta y conexión cada hora.
export const verifyResendLimiter = createLoginLimiter({ windowMs: 60 * 60 * 1000, maxPerAccount: 3, maxPerIp: 10 });
const NAME_MAX = 50;
const FORGOT_MESSAGE = `Si el email tiene una cuenta, te enviamos un link para crear una contraseña nueva. Vence en ${RESET_MINUTES} minutos.`;

const register = async (req, res) => {
    const wait = registerLimiter.retryAfter(req);
    if (wait) {
        return res.status(429).set("Retry-After", String(wait)).send({ status: "error", error: waitMessage(wait, "Demasiados registros desde esta conexión") });
    }
    registerLimiter.fail(req);

    const { first_name, last_name, email, password } = req.body;
    if (!first_name || !last_name || !email || !password) return res.status(400).send({ status: "error", error: "Incomplete values" });
    // La misma regla que muestra el formulario: el servidor es el que decide.
    const problem = passwordProblem(String(password), { email, first_name, last_name });
    if (problem) return res.status(400).send({ status: "error", error: problem });
    const normalizedEmail = String(email).toLowerCase().trim();
    const exists = await usersService.getUserByEmail(normalizedEmail);
    if (exists) return res.status(409).send({ status: "error", error: "User already exists" });

    const user = await usersService.create({
        first_name,
        last_name,
        email: normalizedEmail,
        password: await createHash(String(password)),
        // Hasta abrir el link del email puede navegar, pero no pedir ni reservar libros.
        emailVerified: false,
    });

    // Al registrarse, el usuario queda con la sesión iniciada.
    res.cookie(COOKIE_NAME, signToken(user), cookieOptions());
    res.status(201).send({ status: "success", payload: user._id });
    // El email sale después de responder: si Brevo tarda, el registro no espera.
    sendVerificationEmail(user).catch((error) => console.error(`No se pudo enviar el email de confirmación: ${error.message}`));
}

// Link del email de confirmación: marca la cuenta como confirmada. No pide sesión: el link
// puede abrirse en otro dispositivo. Es un POST desde la página /verificar y no un GET, así
// los programas de correo que abren los links para revisarlos no lo consumen solos.
const verifyEmail = async (req, res) => {
    const user = await confirmEmail(req.body?.token);
    if (!user) return res.status(400).send({ status: "error", error: "El link venció o ya se usó. Ingresa y pide uno nuevo." });
    res.send({ status: "success", message: "¡Listo! Tu email quedó confirmado: ya puedes pedir y reservar libros." });
}

// Pedir otro link de confirmación, con la sesión iniciada.
const resendVerification = async (req, res) => {
    const attempt = { ip: req.ip, body: { email: req.user.email } };
    const wait = verifyResendLimiter.retryAfter(attempt);
    if (wait) return res.status(429).set("Retry-After", String(wait)).send({ status: "error", error: waitMessage(wait, "Ya te enviamos varios emails") });
    const user = await usersService.getUserById(req.user.id);
    if (!user) return res.status(401).send({ status: "error", error: "Debes iniciar sesión" });
    if (isEmailVerified(user)) return res.send({ status: "success", message: "Tu email ya está confirmado." });
    verifyResendLimiter.fail(attempt);
    await sendVerificationEmail(user);
    res.send({ status: "success", message: `Te enviamos un link nuevo a ${user.email}. Vence en ${VERIFY_HOURS} horas.` });
}

const login = async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).send({ status: "error", error: "Incomplete values" });
    // Bloqueado por demasiados fallos: ni siquiera se compara la contraseña.
    const wait = loginLimiter.retryAfter(req);
    if (wait) return res.status(429).set("Retry-After", String(wait)).send({ status: "error", error: waitMessage(wait) });

    const user = await usersService.getUserByEmail(String(email).toLowerCase().trim());
    // Mismo mensaje si el email no existe o la contraseña es incorrecta: no revela qué cuentas existen.
    if (!user || !(await passwordValidation(user, String(password)))) {
        loginLimiter.fail(req);
        return res.status(401).send({ status: "error", error: "Email o contraseña incorrectos" });
    }
    loginLimiter.succeed(req);
    res.cookie(COOKIE_NAME, signToken(user), cookieOptions()).send({ status: "success", message: "Logged in", payload: { role: user.role } });
}

const logout = (req, res) => {
    res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
    res.send({ status: "success", message: "Logged out" });
}

// requireAuth ya verificó el token: aquí solo se devuelve el usuario de la sesión.
const current = (req, res) => res.send({ status: "success", payload: req.user });

const cleanName = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");

// Mi perfil: cambiar nombre y apellido. El email no se cambia acá: identifica la cuenta.
const updateProfile = async (req, res) => {
    const first_name = cleanName(req.body?.first_name);
    const last_name = cleanName(req.body?.last_name);
    if (!first_name || !last_name) return res.status(400).send({ status: "error", error: "Completa nombre y apellido" });
    if (first_name.length > NAME_MAX || last_name.length > NAME_MAX) {
        return res.status(400).send({ status: "error", error: `Nombre y apellido pueden tener hasta ${NAME_MAX} caracteres` });
    }
    await usersService.update(req.user.id, { first_name, last_name });
    res.send({ status: "success", payload: { first_name, last_name } });
}

// Mi perfil: cambiar la contraseña. Pide la actual, aplica la misma regla que el registro
// y cierra las demás sesiones (sube la versión de sesión); esta sesión recibe un token nuevo.
const changePassword = async (req, res) => {
    // El límite se cuenta por cuenta y conexión, como el login.
    const attempt = { ip: req.ip, body: { email: req.user.email } };
    const wait = passwordChangeLimiter.retryAfter(attempt);
    if (wait) return res.status(429).set("Retry-After", String(wait)).send({ status: "error", error: waitMessage(wait) });

    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    if (!currentPassword || !newPassword) return res.status(400).send({ status: "error", error: "Completa la contraseña actual y la nueva" });

    const user = await usersService.getUserById(req.user.id);
    if (!user) return res.status(401).send({ status: "error", error: "Debes iniciar sesión" });
    if (!(await passwordValidation(user, currentPassword))) {
        passwordChangeLimiter.fail(attempt);
        return res.status(400).send({ status: "error", error: "La contraseña actual no es correcta" });
    }
    passwordChangeLimiter.succeed(attempt);

    const problem = passwordProblem(newPassword, { email: user.email, first_name: user.first_name, last_name: user.last_name });
    if (problem) return res.status(400).send({ status: "error", error: problem });
    if (await passwordValidation(user, newPassword)) {
        return res.status(400).send({ status: "error", error: "La contraseña nueva tiene que ser distinta de la actual" });
    }

    const updated = await usersService.changePassword(user._id, await createHash(newPassword));
    res.cookie(COOKIE_NAME, signToken(updated), cookieOptions());
    res.send({ status: "success", message: "Contraseña cambiada. Cerramos las demás sesiones." });
}

// Pide el link para crear una contraseña nueva. La respuesta es siempre la misma, exista o
// no la cuenta, y el email se envía después de responder: ni el mensaje ni la demora
// revelan qué emails están registrados.
const forgotPassword = async (req, res) => {
    const wait = forgotLimiter.retryAfter(req);
    if (wait) return res.status(429).set("Retry-After", String(wait)).send({ status: "error", error: waitMessage(wait, "Demasiados pedidos") });
    const email = typeof req.body?.email === "string" ? req.body.email.toLowerCase().trim() : "";
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).send({ status: "error", error: "Escribe un email válido" });
    }
    forgotLimiter.fail(req);

    const user = await usersService.getUserByEmail(email);
    res.send({ status: "success", message: FORGOT_MESSAGE });
    if (user) {
        sendResetEmail(user).catch((error) => console.error(`No se pudo enviar el email de recuperación: ${error.message}`));
    }
}

// Crea la contraseña nueva con el token del email. Consume el token (sirve una sola vez),
// aplica la regla de contraseñas y cierra todas las sesiones abiertas de la cuenta.
const resetPassword = async (req, res) => {
    const token = req.body?.token;
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const pending = await findValidReset(token);
    if (!pending) return res.status(400).send({ status: "error", error: "El link venció o ya se usó. Pide uno nuevo." });

    const user = await usersService.getUserById(pending.user);
    if (!user) return res.status(400).send({ status: "error", error: "El link venció o ya se usó. Pide uno nuevo." });
    const problem = passwordProblem(newPassword, { email: user.email, first_name: user.first_name, last_name: user.last_name });
    if (problem) return res.status(400).send({ status: "error", error: problem });

    // Recién con todo validado se consume el token; si dos pedidos llegan juntos, gana uno.
    if (!(await consumeReset(token))) return res.status(400).send({ status: "error", error: "El link venció o ya se usó. Pide uno nuevo." });
    await usersService.changePassword(user._id, await createHash(newPassword));
    await clearResets(user._id);
    // El link llegó a ese email: abrirlo prueba que la casilla es de quien tiene la cuenta.
    if (!isEmailVerified(user)) await markEmailVerified(user._id);
    // Quien recuperó su cuenta puede volver a intentar el login sin esperar el bloqueo.
    loginLimiter.succeed({ ip: req.ip, body: { email: user.email } });
    res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
    res.send({ status: "success", message: "Listo: ya puedes ingresar con tu contraseña nueva." });
}

export default {
    changePassword,
    resendVerification,
    verifyEmail,
    forgotPassword,
    resetPassword,
    current,
    login,
    logout,
    register,
    updateProfile,
}
