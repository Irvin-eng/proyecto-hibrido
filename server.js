const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const paypal = require('@paypal/checkout-server-sdk'); // SDK de PayPal
const path = require('path'); // Para manejar rutas
require('dotenv').config();
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json());
// Servir archivos estáticos (CSS, JS, imágenes) desde la carpeta 'public'
app.use(express.static(path.join(__dirname, 'public'))); 

// Configurar PayPal (Sandbox)
const Environment = paypal.core.SandboxEnvironment;
const paypalClient = new paypal.core.PayPalHttpClient(
    new Environment(process.env.PAYPAL_CLIENT_ID, process.env.PAYPAL_CLIENT_SECRET)
);

// Ruta de prueba
app.get('/api/test', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT 1 + 1 AS solution');
        res.json({ 
            message: 'Servidor y Base de Datos funcionando correctamente',
            dbTest: rows[0].solution 
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error conectando a la base de datos' });
    }
});

// Ruta de Registro
app.post('/api/register', async (req, res) => {
    try {
        const { nombre, email, password } = req.body;

        if (!nombre || !email || !password) {
            return res.status(400).json({ error: 'Todos los campos son obligatorios' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const [result] = await db.query(
            'INSERT INTO usuarios (nombre, email, password) VALUES (?, ?, ?)',
            [nombre, email, hashedPassword]
        );

        res.status(201).json({ 
            message: 'Usuario registrado exitosamente',
            userId: result.insertId 
        });

    } catch (error) {
        console.error(error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ error: 'El correo electrónico ya está registrado' });
        }
        res.status(500).json({ error: 'Error en el servidor' });
    }
});

// Ruta de Login
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Todos los campos son obligatorios' });
        }

        const [users] = await db.query('SELECT * FROM usuarios WHERE email = ?', [email]);
        
        if (users.length === 0) {
            return res.status(401).json({ error: 'Credenciales incorrectas' });
        }

        const user = users[0];
        const validPassword = await bcrypt.compare(password, user.password);
        
        if (!validPassword) {
            return res.status(401).json({ error: 'Credenciales incorrectas' });
        }

        const token = jwt.sign(
            { id: user.id, email: user.email }, 
            process.env.JWT_SECRET, 
            { expiresIn: '2h' }
        );

        res.json({ 
            message: 'Login exitoso',
            token: token,
            nombre: user.nombre
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error en el servidor' });
    }
});

// 👇 RUTAS DE PAYPAL 👇
app.post('/api/paypal/create-order', async (req, res) => {
    const { precio, producto } = req.body;
    
    const request = new paypal.orders.OrdersCreateRequest();
    request.prefer("return=representation");
    request.requestBody({
        intent: 'CAPTURE',
        purchase_units: [{
            amount: {
                currency_code: 'MXN',
                value: precio
            },
            description: `Compra de ${producto} en NexusApp`
        }]
    });

    try {
        const order = await paypalClient.execute(request);
        res.json({ id: order.result.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Error al crear la orden de PayPal' });
    }
});

app.post('/api/paypal/capture-order', async (req, res) => {
    const { orderID, producto, precio } = req.body;
    
    const request = new paypal.orders.OrdersCaptureRequest(orderID);
    request.requestBody({});

    try {
        const capture = await paypalClient.execute(request);
        res.json({ 
            success: true, 
            message: 'Pago con PayPal exitoso',
            transactionId: capture.result.id,
            detalles: { producto, precio }
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Error al capturar el pago de PayPal' });
    }
});
// 👆 FIN DE RUTAS DE PAYPAL 👆

// Ruta de Pago Simulado
app.post('/api/checkout', async (req, res) => {
    try {
        const { producto, precio, tarjeta } = req.body;

        if (!producto || !precio) {
            return res.status(400).json({ error: 'Faltan datos del producto' });
        }

        if (!tarjeta || tarjeta.length < 16) {
            return res.status(400).json({ error: 'Número de tarjeta inválido' });
        }

        setTimeout(() => {
            res.status(200).json({
                success: true,
                message: 'Pago procesado exitosamente',
                transactionId: 'TXN-' + Math.floor(Math.random() * 1000000),
                detalles: {
                    producto,
                    precio,
                    tarjetaFinal: tarjeta.slice(-4),
                    fecha: new Date().toISOString()
                }
            });
        }, 2000);

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error en el servidor de pagos' });
    }
});

// 👇 MIDDLEWARE CORREGIDO PARA SERVIR EL LOGIN 👇
app.use((req, res, next) => {
    // Si la ruta no empieza con /api y no tiene un punto (.) que indique que es un archivo (css, js, img)
    // entonces le enviamos el login.html
    if (!req.path.startsWith('/api') && !req.path.includes('.')) {
        res.sendFile(path.join(__dirname, 'public', 'login.html'));
    } else {
        next(); // Si es un archivo o una API, que siga su curso
    }
});

// Iniciar servidor
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor corriendo en el puerto ${PORT}`);
});