import mongoose from 'mongoose';

const collection = 'Users';

const schema = new mongoose.Schema({
    first_name:{
        type: String,
        required:true,
        trim: true
    },
    last_name:{
        type:String,
        required:true,
        trim: true
    },
    email:{
        type:String,
        required:true,
        unique:true,
        lowercase: true,
        trim: true
    },
    password:{
        type:String,
        required:true
    },
    role: {
        type:String,
        // Ver src/utils/roles.js: lector, ayudante de biblioteca, administrador y admin dev.
        enum: ['user', 'ayudante', 'admin', 'dev'],
        default:'user'
    },
    // Versión de las sesiones: cada token guarda la que había al iniciar sesión.
    // Cambiar la contraseña la sube y los tokens anteriores dejan de valer.
    sessionVersion: {
        type: Number,
        default: 0,
        min: 0
    },
    // Email confirmado con el link del registro. Sin valor por defecto a propósito: las cuentas
    // anteriores a la verificación no tienen el campo y cuentan como confirmadas; solo el
    // registro crea cuentas con false (ver isEmailVerified en utils/emailVerification.js).
    emailVerified: {
        type: Boolean
    },
    // Último email de "Para leer después": como mucho uno cada 12 horas.
    readingListNotifiedAt: {
        type: Date,
        default: null
    },

    // Bloqueo por devolver tarde: hasta esta fecha no puede solicitar ni reservar libros
    // (ver src/utils/penalties.js). null: sin bloqueo.
    blockedUntil: {
        type: Date,
        default: null
    },
    blockedReason: {
        type: String,
        default: null,
        maxLength: 200
    },
    books:{
        type:[
            {
                _id:{
                    type:mongoose.SchemaTypes.ObjectId,
                    ref:'Books'
                }
            }
        ],
        default:[]
    }
})

const userModel = mongoose.model(collection,schema);

export default userModel;
