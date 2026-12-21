// Setup aplikasi Express, middleware global, Swagger UI, dan mounting rute API.
// Memakai: src/config/swagger.js, src/routes/auth.routes.js, src/middlewares/errorHandler.js; dipakai oleh: src/server.js.
const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');

const swaggerSpec = require('./config/swagger');
const authRoutes = require('./routes/auth.routes');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

// Setup middleware keamanan, CORS, dan parser JSON global.
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Endpoint health check, OpenAPI JSON, dan dokumentasi Swagger UI.
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customSiteTitle: 'MOKA API Docs' }));

// Pasang seluruh rute autentikasi user management di /api/auth.
app.use('/api/auth', authRoutes);

// Pasang handler 404 dan error global di bagian paling akhir.
app.use(notFound);
app.use(errorHandler);

module.exports = app;
