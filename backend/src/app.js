// Setup aplikasi Express, middleware global, Swagger UI, dan mounting rute API.
// Memakai: src/config/{env,swagger}.js, src/routes/{auth,participant,document,committee,public}.routes.js, src/middlewares/errorHandler.js; dipakai oleh: src/server.js.
const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');

const env = require('./config/env');
const swaggerSpec = require('./config/swagger');
const authRoutes = require('./routes/auth.routes');
const participantRoutes = require('./routes/participant.routes');
const documentRoutes = require('./routes/document.routes');
const committeeRoutes = require('./routes/committee.routes');
const publicRoutes = require('./routes/public.routes');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

// Setup middleware keamanan, CORS credentials (cookie HttpOnly), dan parser JSON 2 MB (aset tema base64).
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));

// Endpoint health check, OpenAPI JSON, dan dokumentasi Swagger UI.
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customSiteTitle: 'MOKA API Docs' }));

// Pasang seluruh rute autentikasi, peserta, CMS panitia, publik (policy/timeline), dan dokumen/template.
app.use('/api/auth', authRoutes);
app.use('/api/participant', participantRoutes);
app.use('/api/committee', committeeRoutes);
app.use('/api', publicRoutes);
app.use('/api', documentRoutes);

// Pasang handler 404 dan error global di bagian paling akhir.
app.use(notFound);
app.use(errorHandler);

module.exports = app;
